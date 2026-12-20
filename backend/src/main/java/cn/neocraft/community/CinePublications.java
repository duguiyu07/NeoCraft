package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.util.*;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.*;
import static cn.neocraft.community.PostApi.fresh;

@RestController
@RequestMapping("/api")
@Transactional(isolation = Isolation.READ_COMMITTED)
class CinePublications {
    record Decision(String action, String id, Long edition, Boolean confirmed) {}
    record Review(String id, CineCards.Card card, boolean mine, boolean partner, String state) {}
    record Work(String id, CineCards.Card card, long publishedAt) {}
    record Listing(String id, String title, List<String> authors, List<CineCards.Craft> crafts, long publishedAt) {}

    private final JdbcClient db;
    private final CineProposals projects;
    private final CineCards cards;
    private final Members members;
    private final OriginPolicy origin;
    private final ObjectMapper json;
    private final Clock clock;

    CinePublications(JdbcClient db,CineProposals projects,CineCards cards,Members members,
                     OriginPolicy origin,ObjectMapper json,Clock clock) {
        this.db=db;
        this.projects=projects;
        this.cards=cards;
        this.members=members;
        this.origin=origin;
        this.json=json;
        this.clock=clock;
    }

    private long lockedEdition(String project) {
        return db.sql("""
            SELECT edition FROM cine_projects WHERE id=? AND first_approved IS NOT NULL
                AND second_approved IS NOT NULL FOR UPDATE
            """).param(project).query(Long.class).optional().orElseThrow(() -> conflict("请先完成双方成果验收"));
    }

    private Optional<Review> review(String project,boolean first) {
        return db.sql("SELECT * FROM cine_publications WHERE project_id=?").param(project).query((rs,i)->{
            boolean withdrawn=rs.getObject("withdrawn_at")!=null;
            boolean a=rs.getObject("first_signed")!=null, b=rs.getObject("second_signed")!=null;
            return new Review(rs.getString("id"),withdrawn ? null :
                json.readValue(rs.getString("card"),CineCards.Card.class),first?a:b,first?b:a,
                withdrawn ? "withdrawn" : rs.getObject("published_at")!=null ? "public" : "draft");
        }).optional();
    }

    @GetMapping("/account/cine-publications/{project}")
    public ResponseEntity<Map<String,Review>> inspect(@PathVariable String project,@RequestParam String member,
            @RequestParam String partner,@RequestParam long revision,HttpServletRequest request) {
        var view=projects.requireProject(request,member,partner,revision,project);
        lockedEdition(project);
        return fresh(review(project,member.equals(view.first())).map(r->Map.of("review",r)).orElse(Map.of()));
    }

    @PostMapping("/account/cine-publications/{project}")
    public ResponseEntity<Review> change(@PathVariable String project,@RequestParam String member,
            @RequestParam String partner,@RequestParam long revision,@RequestBody Decision action,
            HttpServletRequest request) {
        origin.require(request);
        var view=projects.requireProject(request,member,partner,revision,project);
        boolean first=member.equals(view.first());
        long edition=lockedEdition(project);
        if (!Objects.equals(action.edition,edition)) throw conflict("成果版本已经变化");
        var old=review(project,first);
        if ("generate".equals(action.action)) {
            if (old.isPresent()) return fresh(old.get());
            db.sql("INSERT INTO cine_publications(id,project_id,edition,card) VALUES (?,?,?,?)")
                .params(UUID.randomUUID().toString(),project,edition,json.writeValueAsString(cards.create(view,edition))).update();
        } else {
            var r=old.filter(x->x.id.equals(action.id) && !x.state.equals("withdrawn"))
                    .orElseThrow(()->conflict("作品已撤回或编号无效"));
            if (!Boolean.TRUE.equals(action.confirmed)) throw bad("请明确确认操作");
            if ("withdraw".equals(action.action)) {
                db.sql("UPDATE cine_publications SET withdrawn_at=? WHERE id=?").params(clock.millis(),r.id).update();
            } else if ("publish".equals(action.action)) {
                if (r.mine) throw conflict("你已经确认发布");
                members.requirePost(view.first());
                members.requirePost(view.second());
                long now=clock.millis();
                db.sql(first ? "UPDATE cine_publications SET first_signed=? WHERE id=?"
                             : "UPDATE cine_publications SET second_signed=? WHERE id=?").params(now,r.id).update();
                if (r.partner) db.sql("UPDATE cine_publications SET published_at=? WHERE id=?")
                        .params(now,r.id).update();
            } else throw bad("未知操作");
        }
        return fresh(review(project,first).orElseThrow());
    }

    // All public projections, including media, require the original reciprocal grants to remain valid.
    private static final String VISIBLE = """
        FROM cine_publications w JOIN cine_projects j ON j.id=w.project_id AND j.edition=w.edition
        JOIN cine_proposals p ON p.id=j.proposal_id
        JOIN agent_permissions a ON a.member_id=p.first_member AND a.revision=p.first_grant
        JOIN agent_permissions b ON b.member_id=p.second_member AND b.revision=p.second_grant
        JOIN cultural_profiles ca ON ca.member_id=a.member_id AND ca.revision=a.passport_revision
        JOIN cultural_profiles cb ON cb.member_id=b.member_id AND cb.revision=b.passport_revision
        JOIN member_account ma ON ma.id=a.member_id JOIN member_group ga ON ga.id=ma.group_id
        JOIN member_account mb ON mb.id=b.member_id JOIN member_group gb ON gb.id=mb.group_id
        WHERE ga.can_post AND gb.can_post AND ga.can_login AND gb.can_login
          AND a.shared_with=b.member_id AND b.shared_with=a.member_id AND a.max_level>=3 AND b.max_level>=3
          AND p.declined_at IS NULL AND j.first_approved IS NOT NULL AND j.second_approved IS NOT NULL
          AND w.published_at IS NOT NULL AND w.withdrawn_at IS NULL
        """;

    @GetMapping("/cine-works")
    public ResponseEntity<List<Listing>> list(@RequestParam(defaultValue="0") int page,
                                               @RequestParam(defaultValue="") String q) {
        if (page < 0 || q.length() > 160) throw bad("页码或关键词无效");
        // Search public fields before pagination. Captions and unpublished contributions stay out.
        String keyword = q.strip().toLowerCase(Locale.ROOT);
        String filter = keyword.isEmpty() ? "" : """
            AND LOCATE(:keyword, LOWER(CONCAT_WS(' ', w.card->>'$.title',
                w.card->>'$.credits[0].name', w.card->>'$.credits[1].name',
                w.card->>'$.crafts[0].english', w.card->>'$.crafts[1].english'))) > 0
            """;
        int size = 24;
        var query = db.sql("SELECT w.id,w.card,w.published_at " + VISIBLE + filter
                + " ORDER BY w.published_at DESC,w.id DESC LIMIT :limit OFFSET :offset")
                .param("limit",size + 1).param("offset",(long)page * size);
        if (!keyword.isEmpty()) query.param("keyword",keyword);
        var rows = query.query((rs,i)->{
                    var card=json.readValue(rs.getString(2),CineCards.Card.class);
                    return new Listing(rs.getString(1),card.title(),card.credits().stream()
                        .map(CineCards.Credit::name).toList(),card.crafts(),rs.getLong(3));
                }).list();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("X-Has-More",Boolean.toString(rows.size() > size))
                .body(rows.subList(0,Math.min(size,rows.size())));
    }

    @GetMapping("/cine-works/{id}")
    public ResponseEntity<Work> work(@PathVariable String id) {
        return fresh(db.sql("SELECT w.id,w.card,w.published_at "+VISIBLE+" AND w.id=?").param(id)
                .query((rs,i)->new Work(rs.getString(1),json.readValue(rs.getString(2),CineCards.Card.class),
                        rs.getLong(3))).optional().orElseThrow(cn.neocraft.api.ApiErrors::missing));
    }

    @GetMapping("/cine-works/{id}/picture/{slot}")
    public ResponseEntity<byte[]> picture(@PathVariable String id,@PathVariable int slot) {
        if (slot!=0 && slot!=1) throw missing();
        var image=db.sql("""
            SELECT (SELECT c.picture FROM cine_contributions c WHERE c.project_id=j.id
                AND c.owner_id=IF(?=0,p.first_member,p.second_member) AND c.submitted)
            """+VISIBLE+" AND w.id=?").params(slot,id).query((rs,i)->Optional.ofNullable(rs.getBytes(1)))
                .optional().flatMap(x->x).orElseThrow(cn.neocraft.api.ApiErrors::missing);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType("image/webp")).body(image);
    }
}
