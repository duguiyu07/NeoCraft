package cn.neocraft.community;

import tools.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;
import java.util.regex.Pattern;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.missing;

@Service
class PostInteractions {
    private static final Pattern SLUG = Pattern.compile("[a-z0-9][a-z0-9-]{0,95}");
    private static final Pattern UUID = Pattern.compile("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    private static final String KEY = " content_type = :type AND content_id = :id ";
    private static final int PAGE_SIZE = 20;
    private final Inbox inbox;
    private final ObjectMapper json;
    private final JdbcClient db;
    private final Clock clock;

    PostInteractions(JdbcClient db, Clock clock, Inbox inbox, ObjectMapper json) {
        this.inbox = inbox;
        this.json = json;
        this.db = db;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Page read(String type, String id, String member, Long before, Long focus) {
        Target target = visible(type, id, member, false);
        if (before != null && before <= 0) throw bad("分页参数无效");
        return page(target, member, before, focus);
    }

    @Transactional
    public Likes like(String type, String id, String member, boolean liked) {
        Target target = visible(type, id, member, true);
        String sql = liked ? """
                INSERT IGNORE INTO post_like(content_type, content_id, member_id, liked_at) VALUES (:type, :id, :member, :now)
                """ : "DELETE FROM post_like WHERE " + KEY + " AND member_id = :member";
        var statement = query(sql, target).param("member", member);
        if (liked) statement.param("now", clock.millis());
        if (statement.update() == 1 && liked) inbox.send(member, target.owner(), "like", id, null);
        return likes(target, member);
    }

    @Transactional
    public Bookmark bookmark(String type, String id, String member, boolean saved) {
        Target target = visible(type, id, member, true);
        if (saved) {
            if (query("""
                    INSERT IGNORE INTO post_bookmark (content_type, content_id, member_id, saved_at)
                    VALUES (:type, :id, :member, :now)
                    """, target).param("member", member).param("now", clock.millis()).update() == 1)
                inbox.send(member, target.owner(), "bookmark", id, null);
        } else {
            query("DELETE FROM post_bookmark WHERE " + KEY + " AND member_id = :member", target)
                    .param("member", member).update();
        }
        return bookmarks(target, member);
    }

    @Transactional
    public Page comment(String type, String id, String member, String request, String raw, Long parentId,
                        List<Mention> mentions) {
        Target target = visible(type,id,member,true);
        String body = raw == null ? "" : raw.stripTrailing();
        if (request == null || !UUID.matcher(request).matches()) throw bad("评论请求编号无效");
        if (body.isBlank() || body.length()>1500) throw bad("评论需为 1 至 1500 字");
        var previous = db.sql("SELECT seq FROM post_comment WHERE content_id=? AND member_id=? AND request_id=?")
                .params(id,member,request).query(Long.class).optional();
        if (previous.isPresent()) return page(target,member,null,previous.get());
        Map<String,String> recipients = new LinkedHashMap<>();
        Long root = null;
        if (parentId != null) {
            var parent = db.sql("SELECT member_id, COALESCE(root_id,seq) root FROM post_comment WHERE seq=? AND content_id=?")
                    .params(parentId,id).query((rs,i)->new Parent(rs.getString(1),rs.getLong(2)))
                    .optional().orElseThrow(()->bad("回复对象不存在"));
            root = parent.root();
            recipients.put(parent.author(),"reply");
        }
        var selected = mentions == null ? List.<Mention>of() : mentions;
        if (selected.size()>20) throw bad("每条评论最多提及 20 次");
        int end = 0;
        for (Mention mention : selected) {
            if (mention == null || mention.start()<end || mention.id()==null) throw bad("提及位置无效");
            Profiles.requireId(mention.id());
            String name = db.sql("""
                    SELECT COALESCE(p.nickname,m.username) FROM member_account m
                    JOIN member_group g ON g.id=m.group_id LEFT JOIN member_profile p ON p.member_id=m.id
                    WHERE m.id=? AND g.can_login
                    """).param(mention.id()).query(String.class).optional().orElseThrow(()->bad("请重新选择提及的用户"));
            if (!body.startsWith("@"+name,mention.start()) || !name.equals(mention.name()))
                throw bad("请重新选择提及的用户");
            end = mention.start()+name.length()+1;
            recipients.putIfAbsent(mention.id(),"mention");
        }
        if (parentId == null) recipients.putIfAbsent(target.owner(),"comment");
        db.sql("""
                INSERT INTO post_comment(content_type,content_id,member_id,request_id,body,created_at,parent_id,root_id,mentions)
                VALUES ('post',?,?,?,?,?,?,?,?)
                """).params(id,member,request,body,clock.millis(),parentId,root,json.writeValueAsString(selected)).update();
        long seq = db.sql("SELECT LAST_INSERT_ID()").query(Long.class).single();
        recipients.forEach((recipient,event)->inbox.send(member,recipient,event,id,seq));
        return page(target,member,null,seq);
    }

    @Transactional
    public Likes react(String type,String id,String member,long seq,boolean liked) {
        visible(type,id,member,true);
        String owner = db.sql("SELECT member_id FROM post_comment WHERE seq=? AND content_id=?")
                .params(seq,id).query(String.class).optional().orElseThrow(()->missing());
        if (liked) {
            if (db.sql("INSERT IGNORE INTO comment_like VALUES (?,?)").params(seq,member).update()==1)
                inbox.send(member,owner,"comment_like",id,seq);
        } else db.sql("DELETE FROM comment_like WHERE comment_id=? AND member_id=?").params(seq,member).update();
        return new Likes(db.sql("SELECT COUNT(*) FROM comment_like WHERE comment_id=?").param(seq)
                .query(Long.class).single(),liked);
    }

    private Page page(Target target, String member, Long before, Long focus) {
        long count = query("SELECT COUNT(*) FROM post_comment WHERE " + KEY, target).query(Long.class).single();
        var roots = new java.util.ArrayList<>(db.sql("""
                SELECT seq FROM post_comment WHERE content_id=? AND root_id IS NULL AND seq < ?
                ORDER BY seq DESC LIMIT ?
                """).params(target.id(),before==null ? Long.MAX_VALUE : before,PAGE_SIZE+1).query(Long.class).list());
        String cursor = null;
        if (roots.size()>PAGE_SIZE) { roots.removeLast(); cursor=roots.getLast().toString(); }
        if (focus!=null) db.sql("SELECT COALESCE(root_id,seq) FROM post_comment WHERE seq=? AND content_id=?")
                .params(focus,target.id()).query(Long.class).optional().filter(v->!roots.contains(v)).ifPresent(roots::addFirst);
        List<Comment> comments = roots.isEmpty() ? List.of() : db.sql("""
                SELECT c.seq,c.body,c.created_at,c.root_id,c.parent_id,c.mentions,m.id,
                       COALESCE(p.nickname,m.username) nickname,p.avatar_path,g.official,
                       COALESCE(rp.nickname,rm.username) reply_name,rm.id reply_uid,
                       (SELECT COUNT(*) FROM comment_like WHERE comment_id=c.seq) likes,
                       EXISTS(SELECT 1 FROM comment_like WHERE comment_id=c.seq AND member_id=:me) mine
                FROM post_comment c JOIN member_account m ON m.id=c.member_id
                JOIN member_group g ON g.id=m.group_id LEFT JOIN member_profile p ON p.member_id=m.id
                LEFT JOIN post_comment r ON r.seq=c.parent_id
                LEFT JOIN member_account rm ON rm.id=r.member_id LEFT JOIN member_profile rp ON rp.member_id=rm.id
                WHERE c.content_id=:id AND (c.seq IN (:roots) OR c.root_id IN (:roots))
                ORDER BY COALESCE(c.root_id,c.seq) DESC,c.seq
                """).param("id",target.id()).param("roots",roots).param("me",member)
                .query((rs,i)->new Comment(rs.getString("seq"),rs.getString("nickname"),rs.getString("body"),
                        rs.getLong("created_at"),Profiles.author(rs),rs.getString("root_id"),rs.getString("parent_id"),
                        rs.getString("reply_name"),rs.getString("reply_uid"),
                        new Likes(rs.getLong("likes"),rs.getBoolean("mine")),target.owner().equals(rs.getString("id")),
                        rs.getString("mentions")==null ? new Mention[0] : json.readValue(rs.getString("mentions"),Mention[].class))).list();
        return new Page(likes(target,member),bookmarks(target,member),count,comments,cursor);
    }

    private Likes likes(Target target, String member) {
        long count = query("SELECT COUNT(*) FROM post_like WHERE " + KEY, target).query(Long.class).single();
        boolean mine = member != null && query("SELECT EXISTS(SELECT 1 FROM post_like WHERE " + KEY
                + " AND member_id = :member)", target).param("member", member).query(Boolean.class).single();
        return new Likes(count, mine);
    }

    private Bookmark bookmarks(Target target, String member) {
        long count = query("SELECT COUNT(*) FROM post_bookmark WHERE " + KEY, target).query(Long.class).single();
        boolean mine = member != null && query("SELECT EXISTS(SELECT 1 FROM post_bookmark WHERE " + KEY
                + " AND member_id = :member)", target).param("member", member).query(Boolean.class).single();
        return new Bookmark(count, mine);
    }

    private Target visible(String type, String id, String viewer, boolean lock) {
        if (!"post".equals(type) || !SLUG.matcher(id).matches()) throw missing();
        String owner = db.sql("""
                SELECT author_id FROM community_post WHERE id=:id AND withdrawn_at IS NULL AND deleted_at IS NULL
                AND hidden_at IS NULL AND (private_at IS NULL OR author_id=:viewer)
                """ + (lock ? " FOR UPDATE" : "")).param("id",id).param("viewer",viewer)
                .query(String.class).optional().orElseThrow(()->missing());
        return new Target(type,id,owner);
    }

    private JdbcClient.StatementSpec query(String sql, Target target) {
        return db.sql(sql).param("type", target.type()).param("id", target.id());
    }

    public record Likes(long count, boolean mine) {}
    public record Bookmark(long count, boolean mine) {}
    public record Mention(String id,String name,int start) {}
    public record Comment(String id,String author,String body,long createdAt,Profiles.Author authorProfile,
                          String rootId,String parentId,String replyName,String replyUid,Likes likes,boolean postAuthor,
                          Mention[] mentions) {}
    public record Page(Likes likes, Bookmark bookmarks, long commentCount, List<Comment> comments, String nextCursor) {}
    private record Parent(String author,long root) {}
    private record Target(String type, String id,String owner) {}
}
