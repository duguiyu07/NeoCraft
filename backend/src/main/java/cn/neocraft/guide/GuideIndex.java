package cn.neocraft.guide;

import cn.neocraft.community.Posts;
import cn.neocraft.community.PostData.Post;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.*;
import java.time.Clock;
import java.util.concurrent.atomic.AtomicBoolean;

/** The projection is disposable. No search hit grants permission to read the post. */
@Service
public class GuideIndex {
    static final String MODEL = "bge-small-zh-v1.5-q8-2";
    static final String PUBLIC = "p.withdrawn_at IS NULL AND p.deleted_at IS NULL AND p.hidden_at IS NULL AND p.private_at IS NULL";
    private final JdbcClient db;
    private final Posts posts;
    private final AgentClient agent;
    private final TransactionTemplate transaction;
    private final Clock clock;
    private final boolean enabled;
    private final AtomicBoolean working = new AtomicBoolean();
    private volatile String generation = "";
    private final Set<String> sent = new HashSet<>();
    private long nextScan, nextSync, retryAfter;
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(GuideIndex.class);

    GuideIndex(JdbcClient db, Posts posts, AgentClient agent, TransactionTemplate transaction, Clock clock,
               @Value("${GUIDE_VECTOR_ENABLED:true}") boolean enabled) {
        this.db = db;
        this.posts = posts;
        this.agent = agent;
        this.transaction = transaction;
        this.clock = clock;
        this.enabled = enabled;
    }

    record Job(String id, int revision, long due, int attempts) {}
    record Ack(String generation) {}
    record Hit(String key, int position, double score) {}
    static String key(String id, int revision) { return id + ":" + revision; }

    // Run outside Spring's single scheduler thread so text cards can continue to run.
    @Scheduled(initialDelay=3500, fixedDelay=1500)
    void schedule() {
        if (!enabled || !working.compareAndSet(false, true)) return;
        Thread.startVirtualThread(() -> {
            try {
                long now = clock.millis();
                if (now >= nextScan) {
                    reconcile();
                    nextScan = now + 8000;
                }
                if (now < retryAfter) return;
                List<Job> jobs = db.sql("""
                    SELECT post_id, revision, due_at, attempts FROM guide_index_job
                    WHERE due_at <= ? AND model=? AND attempts < 6 ORDER BY due_at,post_id LIMIT 12
                    """).params(now, MODEL).query((r,i) -> new Job(r.getString(1),r.getInt(2),r.getLong(3),r.getInt(4))).list();
                for (Job job : jobs) {
                    if (!build(job)) {retryAfter = now+15000;break;}
                }
                if (!jobs.isEmpty() || clock.millis() >= nextSync) {
                    sync();
                    nextSync = clock.millis() + (generation.isEmpty()?1500:10000);
                }
            } catch (RuntimeException e) {
                LOG.warn("Guide index temporarily unavailable: {}", e.getClass().getSimpleName());
            } finally { working.set(false); }
        });
    }

    // Covers moderation and privacy changes even when revision did not advance.
    void reconcile() {
        db.sql("DELETE j FROM guide_index_job j LEFT JOIN community_post p ON p.id=j.post_id "
                + "WHERE p.id IS NULL OR NOT (" + PUBLIC + ") OR p.revision<>j.revision OR j.model<>?")
                .param(MODEL).update();
        db.sql("UPDATE guide_index_job SET attempts=0 WHERE attempts>=6 AND due_at<?")
                .param(clock.millis()-600000).update();
        db.sql("INSERT IGNORE INTO guide_index_job(post_id,revision,model,due_at) SELECT p.id,p.revision,?,0 "
                + "FROM community_post p LEFT JOIN guide_index_job j ON p.id=j.post_id WHERE j.post_id IS NULL AND "
                + PUBLIC + " AND p.id NOT IN ('about','privacy')").param(MODEL).update();
    }

    static List<String> chunks(Post post) {
        String body = post.markdown().replaceAll("(?s)<!--.*?-->|!\\[[^\\]]*]\\([^)]*\\)", "").replaceAll("(?m)^\\s*[-*] \\[.*$|https?://\\S+", "").strip();
        List<String> parts = new ArrayList<>();
        for (int start=0; start<body.length(); ) {
            int end = Math.min(start+340, body.length());
            if (end < body.length()) {
                int split = Math.max(body.lastIndexOf('\n', end), body.lastIndexOf('。', end));
                if (split > start+175) end = split+1;
                if (end < body.length() && Character.isLowSurrogate(body.charAt(end))) end--;
            }
            String excerpt = body.substring(start,end).strip();
            if (!excerpt.isEmpty()) parts.add(excerpt);
            start = end;
        }
        if (parts.isEmpty()) parts.add(post.summary().isBlank() ? post.title() : post.summary());
        return parts;
    }

    private boolean build(Job j) {
        long lease = clock.millis()+90000;
        if (db.sql("UPDATE guide_index_job SET due_at=?,attempts=attempts+1 WHERE post_id=? AND revision=? AND due_at=? AND model=?")
                .params(lease,j.id,j.revision,j.due,MODEL).update()!=1) return true;
        try {
            Post p = posts.published(j.id,null);
            if (p.revision()!=j.revision) return true;
            var texts = chunks(p).stream().map(s -> p.title()+"\n"+s).toList();
            List<String> vectors = new ArrayList<>();
            for (int i=0; i<texts.size(); i+=32) {
                var batch = texts.subList(i,Math.min(texts.size(),i+32));
                var rows = agent.retrieval("embed",Map.of("model",MODEL,"texts",batch),String[].class,30000);
                if (rows.length!=batch.size()) throw new IllegalStateException();
                Collections.addAll(vectors,rows);
            }
            transaction.executeWithoutResult(status -> {
                int claimed = db.sql("UPDATE guide_index_job j JOIN community_post p ON p.id=j.post_id SET j.due_at=NULL "
                        + "WHERE j.post_id=? AND j.revision=? AND j.due_at=? AND j.model=? AND j.revision=p.revision AND "+PUBLIC)
                        .params(j.id,j.revision,lease,MODEL).update();
                if (claimed!=1) return;
                db.sql("DELETE FROM guide_post_chunk WHERE post_id=?").param(j.id).update();
                for (int i=0;i<vectors.size();i++) {
                    byte[] bytes = Base64.getDecoder().decode(vectors.get(i));
                    if (bytes.length!=2048) throw new IllegalStateException();
                    db.sql("INSERT INTO guide_post_chunk VALUES (?,?,?,?,UNHEX(SHA2(?,256)),512,?)")
                            .params(j.id,j.revision,MODEL,i,texts.get(i),bytes).update();
                }
            });
            return true;
        } catch (RuntimeException e) {
            db.sql("UPDATE guide_index_job SET due_at=? WHERE post_id=? AND due_at=?")
                    .params(clock.millis()+(5000L<<j.attempts),j.id,lease).update();
            LOG.warn("Guide embedding retry {} ({})",j.attempts+1,e.getClass().getSimpleName());
            return false;
        }
    }

    private void sync() {
        Map<String,String> ready = new LinkedHashMap<>();
        db.sql("SELECT post_id,revision FROM guide_index_job WHERE due_at IS NULL AND model=?").param(MODEL)
                .query((rs,i) -> Map.entry(key(rs.getString(1),rs.getInt(2)),rs.getString(1))).list()
                .forEach(e -> ready.put(e.getKey(),e.getValue()));
        if (generation.isEmpty()) sent.clear();
        Set<String> remove = new HashSet<>(sent);
        remove.removeAll(ready.keySet());
        Map<String,List<String>> add = new LinkedHashMap<>();
        for (var e: ready.entrySet()) {
            if (sent.contains(e.getKey())) continue;
            var rows = db.sql("SELECT embedding FROM guide_post_chunk WHERE post_id=? AND model=? AND CONCAT(post_id,':',revision)=? ORDER BY position_no")
                    .params(e.getValue(),MODEL,e.getKey()).query((rs,i) -> Base64.getEncoder().encodeToString(rs.getBytes(1))).list();
            if (!rows.isEmpty()) add.put(e.getKey(),rows);
            if (add.size()==48) break;
        }
        if (ready.isEmpty() && sent.isEmpty()) return;
        String next = remove.isEmpty() && add.isEmpty()? generation : UUID.randomUUID().toString();
        var ack = agent.retrieval("index",Map.of("model",MODEL,"generation",next,"previous",generation,
                "remove",remove,"vectors",add),Ack.class,6000);
        generation = ack.generation();
        sent.removeAll(remove);
        sent.addAll(add.keySet());
        if (generation.isEmpty()) sent.clear();
    }

    List<Hit> search(String text) {
        String current = generation;
        if (!enabled || current.isEmpty()) return List.of();
        try {
            return List.of(agent.retrieval("search",Map.of("model",MODEL,"text",text,"generation",current),Hit[].class,1800));
        } catch (RuntimeException e) { return List.of(); }
    }
}
