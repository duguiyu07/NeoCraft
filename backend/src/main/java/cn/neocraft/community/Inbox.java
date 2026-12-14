package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Clock;
import java.util.List;
import java.util.Map;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.community.PostApi.fresh;

@RestController
@RequestMapping("/api/messages")
public class Inbox {
    private final JdbcClient db;
    private final Members members;
    private final OriginPolicy origin;
    private final Clock clock;

    public Inbox(JdbcClient db, Members members, OriginPolicy origin, Clock clock) {
        this.db = db;
        this.members = members;
        this.origin = origin;
        this.clock = clock;
    }

    void send(String actor, String recipient, String event, String post, Long comment) {
        if (actor.equals(recipient)) return;
        String section = switch (event) {
            case "follow" -> "followers";
            case "like", "bookmark", "comment_like" -> "likes";
            default -> "comments";
        };
        db.sql("""
                INSERT INTO notification(actor,recipient,event,section,post_id,comment_id,created_at)
                VALUES(?,?,?,?,?,?,?)
                """).params(actor, recipient, event, section, post, comment, clock.millis()).update();
    }

    record Notice(String id, Profiles.Author actor, String event, long createdAt, boolean seen,
                  String postId, String title, String image, String commentId, String body,
                  String quote, boolean liked, boolean author) {}
    record Page(List<Notice> items, String nextCursor) {}

    @GetMapping
    ResponseEntity<Page> list(@RequestParam String section, @RequestParam(required=false) Long before,
                              HttpServletRequest request) {
        String me = members.require(request).id();
        if (!List.of("comments","likes","followers").contains(section)) throw bad("无效的消息栏");
        var rows = db.sql("""
                SELECT n.seq,n.event,n.created_at,n.seen,m.id,COALESCE(p.nickname,m.username) nickname,
                    p.avatar_path,g.official,t.id post_id,t.title,t.images_json->>'$[0].src' image,
                    c.seq comment_id,c.body,q.body quote,l.member_id IS NOT NULL liked,t.author_id=n.actor author
                FROM notification n JOIN member_account m ON m.id=n.actor
                JOIN member_group g ON g.id=m.group_id LEFT JOIN member_profile p ON p.member_id=m.id
                LEFT JOIN community_post t ON t.id=n.post_id AND t.hidden_at IS NULL AND t.deleted_at IS NULL
                    AND t.withdrawn_at IS NULL AND (t.private_at IS NULL OR t.author_id=n.recipient)
                LEFT JOIN post_comment c ON c.seq=n.comment_id AND c.content_id=t.id
                LEFT JOIN post_comment q ON q.seq=c.parent_id AND q.content_id=t.id
                LEFT JOIN comment_like l ON l.comment_id=c.seq AND l.member_id=n.recipient
                WHERE n.recipient=? AND n.section=? AND n.seq<? ORDER BY n.seq DESC LIMIT 31
                """).params(me,section,before==null ? Long.MAX_VALUE : before).query((rs,i) ->
                new Notice(rs.getString("seq"), Profiles.author(rs),rs.getString("event"),rs.getLong("created_at"),
                        rs.getBoolean("seen"),rs.getString("post_id"),rs.getString("title"),rs.getString("image"),
                        rs.getString("comment_id"),rs.getString("body"),rs.getString("quote"),
                        rs.getBoolean("liked"),rs.getBoolean("author"))).list();
        return fresh(new Page(rows.stream().limit(30).toList(),rows.size()>30 ? rows.get(29).id() : null));
    }

    @GetMapping("/unread")
    ResponseEntity<Map<String,Long>> unread(HttpServletRequest request) {
        String me = members.require(request).id();
        return fresh(db.sql("""
                SELECT COUNT(IF(section='comments',1,NULL)), COUNT(IF(section='likes',1,NULL)),
                    COUNT(IF(section='followers',1,NULL)) FROM notification WHERE recipient=? AND NOT seen
                """).param(me).query((rs,i)->Map.of("comments",rs.getLong(1),"likes",rs.getLong(2),
                "followers",rs.getLong(3))).single());
    }

    @PutMapping("/{id}/read")
    ResponseEntity<Map<String,Boolean>> read(@PathVariable long id,HttpServletRequest request) {
        origin.require(request);
        db.sql("UPDATE notification SET seen=TRUE WHERE seq=? AND recipient=?")
                .params(id,members.require(request).id()).update();
        return fresh(Map.of("seen",true));
    }

    @GetMapping("/people")
    ResponseEntity<List<Profiles.Author>> search(@RequestParam String q,HttpServletRequest request) {
        members.require(request);
        members.limit(request,"mention-search",180);
        if (q.length()>60) throw bad("搜索内容过长");
        return fresh(db.sql("""
                SELECT m.id,COALESCE(p.nickname,m.username) nickname,p.avatar_path,g.official
                FROM member_account m JOIN member_group g ON g.id=m.group_id
                LEFT JOIN member_profile p ON p.member_id=m.id
                WHERE g.can_login AND (CAST(m.id AS CHAR)=:q OR LOCATE(:q,COALESCE(p.nickname,m.username))>0)
                ORDER BY CAST(m.id AS CHAR)=:q DESC,m.id LIMIT 10
                """).param("q",q.strip()).query((rs,i)->Profiles.author(rs)).list());
    }
}
