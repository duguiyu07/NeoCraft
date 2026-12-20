package cn.neocraft.community;

import cn.neocraft.content.UploadImage;
import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.Clock;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import static cn.neocraft.api.ApiErrors.*;
import static cn.neocraft.community.PostApi.fresh;

@RestController
@RequestMapping("/api/account/cine-workspace/{project}")
@Transactional(isolation = Isolation.READ_COMMITTED, rollbackFor = IOException.class)
class CineWorkspace {
    record Task(String owner, String role, String status, String caption, String feedback,
                boolean picture, boolean approved) {}
    record Board(long edition, String topic, String outcome, List<Task> tasks, int progress, boolean complete) {}

    private final CineProposals proposals;
    private final JdbcClient db;
    private final Clock clock;
    private final OriginPolicy origin;

    CineWorkspace(CineProposals proposals, JdbcClient db, Clock clock, OriginPolicy origin) {
        this.proposals = proposals;
        this.db = db;
        this.clock = clock;
        this.origin = origin;
    }

    // A missing row is an unstarted task, including for projects created before V21.
    private Task task(String project, String owner, String role, boolean approved) {
        return db.sql("""
            SELECT submitted, caption, feedback, picture IS NOT NULL AS has_picture
            FROM cine_contributions WHERE project_id=? AND owner_id=?
            """).params(project,owner).query((rs,i) -> new Task(owner,role,
                rs.getBoolean(1) ? "submitted" : "working",rs.getString(2),rs.getString(3),
                rs.getBoolean(4),approved)).optional().orElse(new Task(owner,role,"todo","","",false,false));
    }

    private Board board(CineProposals.View view) {
        String id = view.projectId();
        record State(long edition, boolean left, boolean right) {}
        State state = db.sql("SELECT edition,first_approved,second_approved FROM cine_projects WHERE id=?")
                .param(id).query((rs,i) -> new State(rs.getLong(1),rs.getObject(2)!=null,rs.getObject(3)!=null)).single();
        var plan = view.plan();
        var tasks = List.of(task(id,view.first(),plan.firstRole(),state.left),
                task(id,view.second(),plan.secondRole(),state.right));
        int progress = 50 * (int) tasks.stream().filter(t -> t.status.equals("submitted")).count();
        return new Board(state.edition,plan.topic(),plan.outcome(),tasks,progress,state.left && state.right);
    }

    @GetMapping
    public ResponseEntity<Board> read(@PathVariable String project, @RequestParam String member,
            @RequestParam String partner, @RequestParam long revision, HttpServletRequest request) {
        return fresh(board(proposals.requireProject(request,member,partner,revision,project)));
    }

    @GetMapping("/picture")
    public ResponseEntity<byte[]> picture(@PathVariable String project, @RequestParam String member,
            @RequestParam String partner, @RequestParam long revision, @RequestParam String owner,
            @RequestParam long edition, HttpServletRequest request) {
        proposals.requireProject(request,member,partner,revision,project);
        if (!owner.equals(member) && !owner.equals(partner)) throw missing();
        byte[] data = db.sql("""
            SELECT c.picture FROM cine_contributions c JOIN cine_projects j ON c.project_id=j.id
            WHERE j.id=? AND c.owner_id=? AND j.edition=? AND c.picture IS NOT NULL
            """).params(project,owner,edition).query((rs,i) -> rs.getBytes(1)).optional()
                .orElseThrow(cn.neocraft.api.ApiErrors::missing);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .contentType(MediaType.parseMediaType("image/webp")).body(data);
    }

    private static String text(String value, int max) {
        if (value == null || value.isBlank() || value.length()>max ||
                value.chars().anyMatch(c -> Character.isISOControl(c) && c!='\n' && c!='\r' && c!='\t'))
            throw bad("请填写 1 至 " + max + " 字的有效内容");
        return value.strip();
    }

    @PostMapping
    public ResponseEntity<Board> change(@PathVariable String project, @RequestParam String member,
            @RequestParam String partner, @RequestParam long revision, @RequestParam long edition,
            @RequestParam String action, @RequestParam(required=false) String content,
            @RequestParam(defaultValue="false") boolean removePicture,
            @RequestPart(required=false) MultipartFile file, HttpServletRequest request) throws IOException {
        origin.require(request);
        var view = proposals.requireProject(request,member,partner,revision,project);
        Board current = board(view);
        if (edition != current.edition) throw conflict("成果版本已更新，请重新预览");
        if (current.complete) throw conflict("双方已验收，成果已锁定");
        boolean first = member.equals(view.first());
        Task mine = current.tasks.get(first ? 0 : 1);
        switch (action) {
            case "approve" -> {
                if (current.progress != 100 || mine.approved) throw conflict("请等待双方提交，且每版每人只能验收一次");
                db.sql(first ? "UPDATE cine_projects SET first_approved=? WHERE id=?"
                             : "UPDATE cine_projects SET second_approved=? WHERE id=?")
                        .params(clock.millis(),project).update();
                // Approval doesn't change the content edition. Concurrent peer votes can both succeed.
                return fresh(board(view));
            }
            case "start" -> {
                if (!mine.status.equals("todo")) throw conflict("任务已经开始");
                db.sql("INSERT INTO cine_contributions(project_id,owner_id) VALUES (?,?)")
                        .params(project,member).update();
            }
            case "submit" -> {
                String caption = text(content,1200);
                if (file != null && (file.isEmpty() || removePicture)) throw bad("请选择有效图片");
                byte[] image = file == null ? null : UploadImage.encode(file);
                db.sql("""
                    INSERT INTO cine_contributions(project_id,owner_id,submitted,caption,picture)
                    VALUES (?,?,TRUE,?,?) AS incoming ON DUPLICATE KEY UPDATE
                    submitted=TRUE,caption=incoming.caption,feedback='',
                    picture=IF(?,NULL,COALESCE(incoming.picture,cine_contributions.picture))
                    """).params(project,member,caption,image,removePicture).update();
            }
            case "revise" -> {
                if (current.progress != 100) throw conflict("双方提交后才能请求修改");
                db.sql("UPDATE cine_contributions SET submitted=FALSE,feedback=? WHERE project_id=? AND owner_id=?")
                        .params(text(content,300),project,partner).update();
            }
            default -> throw bad("无效操作");
        }
        db.sql("UPDATE cine_projects SET edition=edition+1,first_approved=NULL,second_approved=NULL WHERE id=?")
                .param(project).update();
        return fresh(board(view));
    }
}
