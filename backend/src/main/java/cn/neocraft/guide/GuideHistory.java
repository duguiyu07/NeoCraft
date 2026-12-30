package cn.neocraft.guide;

import cn.neocraft.community.Members;
import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.*;
import static cn.neocraft.guide.GuideContract.*;

@RestController
@RequestMapping("/api/guide")
class GuideHistory {
    private final JdbcTemplate db;
    private final Members members;
    private final OriginPolicy origin;
    private final ObjectMapper json;
    private final Clock clock;

    GuideHistory(JdbcTemplate db, Members members, OriginPolicy origin, ObjectMapper json, Clock clock) {
        this.db=db; this.members=members; this.origin=origin; this.json=json; this.clock=clock;
    }

    record Conversation(String id, String title, String skill, long updatedAt, String parentId) {}
    record Exchange(long seq,String id,String question,List<String> refs,Map<String,Object> answer,long at) {}
    record Start(UUID id,String skill,UUID parentId) {}
    record Turn(List<Message> messages,List<String> refs,Map<String,Object> replay) {}
    record Card(String id,String title,String cover,String author,String avatar,int likes) {}

    private static final RowMapper<Conversation> CONVERSATION = (row, index) -> new Conversation(
            row.getString("id"), row.getString("title"), row.getString("skill"),
            row.getLong("updated_at"), row.getString("parent_id"));

    @ModelAttribute
    void privateResponse(HttpServletResponse response) {
        response.setHeader("Cache-Control","private, no-store");
    }

    private Conversation own(String uid,UUID id,boolean lock) {
        return db.query("SELECT * FROM guide_conversation WHERE member_id=? AND id=?"+(lock?" FOR UPDATE":""),
            CONVERSATION, uid, id.toString())
            .stream().findFirst().orElseThrow(()->missing());
    }

    @PostMapping("/conversations")
    @Transactional
    public Conversation create(HttpServletRequest req,@RequestBody Start start) {
        origin.require(req);
        String uid=members.require(req).id();
        if(start.id()==null || !Set.of("chat","trip").contains(Objects.toString(start.skill(),"")))throw bad("无效模式");
        if(start.parentId()!=null) {
            if(!"trip".equals(start.skill())) throw bad("无效的来源对话");
            own(uid,start.parentId(),true);
        }
        db.update("""
            INSERT INTO guide_conversation(id,member_id,title,skill,parent_id,updated_at) VALUES(?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE id=id
            """,start.id().toString(),uid,"",start.skill(),Objects.toString(start.parentId(),null),clock.millis());
        return own(uid,start.id(),false);
    }

    @GetMapping("/conversations")
    List<Conversation> list(HttpServletRequest req,@RequestParam(defaultValue="0") int page) {
        if(page<0||page>100000)throw bad("页码无效");
        return db.query("""
            SELECT * FROM guide_conversation c WHERE member_id=? AND EXISTS
            (SELECT 1 FROM guide_exchange e WHERE e.conversation_id=c.id)
            ORDER BY updated_at DESC,id DESC LIMIT 30 OFFSET ?
            """, CONVERSATION, members.require(req).id(), page * 30);
    }

    @DeleteMapping("/conversations/{id}")
    @Transactional
    public void delete(HttpServletRequest req,@PathVariable UUID id) {
        origin.require(req);
        String uid=members.require(req).id();
        db.update("""
            DELETE r FROM guide_run r JOIN guide_exchange e ON e.answer->>'$.run.id'=r.id
            JOIN guide_conversation c ON e.conversation_id=c.id
            WHERE c.member_id=? AND c.id=? AND r.member_id=? AND r.saved=FALSE
            """,uid,id.toString(),uid);
        db.update("DELETE FROM guide_conversation WHERE member_id=? AND id=?",uid,id.toString());
    }

    @GetMapping("/conversations/{id}/messages")
    List<Exchange> messages(HttpServletRequest req,@PathVariable UUID id,
                            @RequestParam(defaultValue="9223372036854775807") long before) {
        String uid=members.require(req).id();
        own(uid,id,false);
        return history(uid,id.toString(),before,30);
    }

    @SuppressWarnings("unchecked")
    private List<Exchange> history(String uid,String id,long before,int limit) {
        return db.query("""
            SELECT e.* FROM guide_exchange e JOIN guide_conversation c ON c.id=e.conversation_id
            WHERE c.member_id=? AND c.id=? AND seq<? ORDER BY seq DESC LIMIT ?
            """,(r,i)->new Exchange(r.getLong("seq"),r.getString("request_id"),r.getString("question"),
                Arrays.asList(json.readValue(r.getString("refs"),String[].class)),
                r.getString("answer")==null?null:json.readValue(r.getString("answer"),Map.class),
                r.getLong("started_at")),uid,id,before,limit);
    }

    @GetMapping("/conversations/for-run/{id}")
    Optional<Conversation> forRun(HttpServletRequest req,@PathVariable UUID id) {
        String uid=members.require(req).id();
        return db.query("""
            SELECT c.* FROM guide_conversation c JOIN guide_exchange e ON e.conversation_id=c.id
            WHERE c.member_id=? AND e.answer->>'$.run.id'=? ORDER BY e.seq DESC LIMIT 1
            """, CONVERSATION, uid, id.toString()).stream().findFirst();
    }

    private static final java.util.regex.Pattern TRAVEL=java.util.regex.Pattern.compile(
        "出发|目的地|前往|去|游玩|旅行|旅游|行程|住宿|景点|酒店|人均|总共|合计|"+
        "不限预算|预算不限|无预算限制|预算|日期待定|时间待定|灵活时间|自由行|日期.{0,3}[月号日]|"+
        "周末|自驾|高铁|飞机|带孩子|亲子|慢游|出行|出游|打算|喜欢|偏好|同行|"+
        "[0-9一二两三四五六七八九十]+个?[天晚人位月元万]|20[0-9]{2}-");

    @Transactional
    public Turn begin(String uid,Request req,List<Message> input) {
        var supplied=req.references()==null?List.<String>of():req.references();
        if(supplied.size()>10||supplied.stream().anyMatch(x->x==null||!x.matches("[a-z0-9-]{1,96}")))
            throw bad("每次最多引用 10 篇有效贴文");
        var refs=supplied.stream().distinct().toList();
        if(req.conversationId()==null)return new Turn(input,refs,null);
        Conversation c=own(uid,req.conversationId(),true);
        var prior=db.query("SELECT answer FROM guide_exchange WHERE request_id=? AND conversation_id=?",
            (row,n)->row.getString(1),req.id().toString(),c.id());
        if(!prior.isEmpty()&&prior.getFirst()!=null)
            return new Turn(input,refs,json.readValue(prior.getFirst(),new tools.jackson.core.type.TypeReference<Map<String,Object>>(){}));
        var current=input.getLast();
        var recent=history(uid,c.id(),Long.MAX_VALUE,6);
        for(var e:recent) {
            if(e.answer()==null)throw conflict("当前对话正在生成回复");
        }
        var messages=new ArrayList<Message>();
        // Only bring prior user requirements into the isolated planning conversation.
        if(c.parentId()!=null&&recent.isEmpty()) {
            var parent=history(uid,c.parentId(),Long.MAX_VALUE,30).stream()
                .filter(e->e.answer()!=null&&TRAVEL.matcher(e.question()).find()).limit(6).toList();
            for(var e:parent.reversed())messages.add(new Message("user",Redaction.clean(e.question())));
        }
        for(var e:recent.reversed()) {
            messages.add(new Message("user",Redaction.clean(e.question())));
            String text = Redaction.clean(Objects.toString(e.answer().get("text"), ""), 1200);
            if (!text.isBlank()) messages.add(new Message("assistant", text));
        }
        messages.add(current);
        if(refs.isEmpty()&&("trip".equals(req.skill())||current.content().matches("(?s).*(贴文|攻略|之前|刚才|引用|这些|那篇|参考|文章|上面|其中|再推荐).*"))) {
            refs=db.query("""
                SELECT refs FROM guide_exchange WHERE conversation_id=? AND answer->>'$.explicitRefs'='true'
                ORDER BY seq DESC LIMIT 1
                """,(row,i)->Arrays.asList(json.readValue(row.getString(1),String[].class)),c.id())
                .stream().findFirst().orElse(List.of());
        }
        long now=clock.millis();
        db.update("INSERT INTO guide_exchange(conversation_id,request_id,question,refs,started_at) VALUES(?,?,?,?,?)",
            c.id(),req.id().toString(),current.content(),json.writeValueAsString(refs),now);
        db.update("UPDATE guide_conversation SET title=IF(title='',LEFT(?,60),title),updated_at=? WHERE id=?",
            current.content(),now,c.id());
        return new Turn(messages,refs,null);
    }

    @Transactional
    public void finish(Request req,Map<String,Object> reply) {
        if(req.conversationId()==null)return;
        var saved=new LinkedHashMap<>(reply);
        long answeredAt=clock.millis();
        saved.put("answeredAt",answeredAt);
        if(req.postId()!=null&&!reply.containsKey("run"))saved.put("postId",req.postId());
        if(req.references()!=null&&!req.references().isEmpty())saved.put("explicitRefs",true);
        if(db.update("UPDATE guide_exchange SET answer=? WHERE request_id=? AND conversation_id=? AND answer IS NULL",
            json.writeValueAsString(saved),req.id().toString(),req.conversationId().toString())!=1)
            throw conflict("对话已删除或请求已结束");
        db.update("UPDATE guide_conversation SET updated_at=? WHERE id=?",
            answeredAt,req.conversationId().toString());
    }

    void abort(Request req) {
        if(req.conversationId()==null)return;
        String id=req.conversationId().toString();
        if(db.update("DELETE FROM guide_exchange WHERE request_id=? AND conversation_id=? AND answer IS NULL",
                req.id().toString(),id)>0){
            db.update("""
                UPDATE guide_conversation SET updated_at=COALESCE((
                  SELECT COALESCE(CAST(answer->>'$.answeredAt' AS UNSIGNED), started_at)
                  FROM guide_exchange WHERE conversation_id=? ORDER BY seq DESC LIMIT 1
                ),0) WHERE id=?
                """,id,id);
        }
    }

    void visit(String uid,String post) {
        db.update("""
            INSERT INTO guide_post_visit(member_id,post_id,viewed_at) VALUES(?,?,?)
            ON DUPLICATE KEY UPDATE viewed_at=?
            """,uid,post,clock.millis(),clock.millis());
    }

    @Scheduled(fixedDelay=60000)
    void expire() {
        db.update("DELETE FROM guide_exchange WHERE answer IS NULL AND started_at<?",clock.millis()-120000);
        db.update("DELETE FROM guide_post_visit WHERE viewed_at<? LIMIT 5000",cutoff());
        db.update("""
            DELETE FROM guide_conversation WHERE updated_at<? AND NOT EXISTS
            (SELECT 1 FROM guide_exchange WHERE conversation_id=guide_conversation.id) LIMIT 500
            """,clock.millis()-Duration.ofDays(1).toMillis());
    }

    private long cutoff(){return clock.millis()-Duration.ofDays(30).toMillis();}

    @DeleteMapping("/visits")
    void clear(HttpServletRequest req) {
        origin.require(req);
        db.update("DELETE FROM guide_post_visit WHERE member_id=?",members.require(req).id());
    }

    @GetMapping("/reference-posts")
    List<Card> cards(HttpServletRequest req,@RequestParam String source,@RequestParam(defaultValue="") String q,
                     @RequestParam(defaultValue="0") int page) {
        if(page<0||page>10000||q.length()>100)throw bad("搜索条件无效");
        String uid=members.require(req).id();
        String from=switch(source) {
            case "bookmarked" -> "JOIN post_bookmark r ON r.content_type='post' AND r.content_id=p.id AND r.member_id=?";
            case "liked" -> "JOIN post_like r ON r.content_type='post' AND r.content_id=p.id AND r.member_id=?";
            case "published" -> "JOIN member_account r ON r.id=p.author_id AND r.id=?";
            case "history" -> "JOIN guide_post_visit r ON r.post_id=p.id AND r.member_id=? AND r.viewed_at>"+cutoff();
            default -> throw bad("无效来源");
        };
        String sort=switch(source) {
            case "bookmarked" -> "r.saved_at";
            case "liked" -> "r.liked_at";
            case "published" -> "p.published_at";
            default -> "r.viewed_at";
        };
        return db.query("""
            SELECT p.id,p.title, NULLIF(JSON_UNQUOTE(JSON_EXTRACT(p.images_json,'$[0].src')),'null'),
                COALESCE(u.nickname,m.username),u.avatar_path,
                (SELECT COUNT(*) FROM post_like l WHERE l.content_type='post' AND l.content_id=p.id)
            FROM community_post p JOIN member_account m ON m.id=p.author_id
            LEFT JOIN member_profile u ON u.member_id=m.id
            """+from+" "+"""
             WHERE p.id <> 'privacy' AND p.hidden_at IS NULL AND p.withdrawn_at IS NULL AND p.deleted_at IS NULL AND p.private_at IS NULL
             AND (LOCATE(?,p.title)>0 OR LOCATE(?,p.summary)>0 OR LOCATE(?,COALESCE(u.nickname,m.username))>0)
             ORDER BY """+" "+sort+" DESC,p.id DESC LIMIT 24 OFFSET ?",
            (r,i)->new Card(r.getString(1),r.getString(2),r.getString(3),r.getString(4),cn.neocraft.community.Profiles.avatar(r.getString(5)),r.getInt(6)),
            uid,q,q,q,page*24);
    }
}
