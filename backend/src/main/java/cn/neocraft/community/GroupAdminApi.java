package cn.neocraft.community;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.List;
import java.util.Set;

import static cn.neocraft.api.ApiErrors.*;

@RestController
@RequestMapping("/admin/api")
public class GroupAdminApi {
    private final JdbcClient db;
    private final Profiles profiles;

    private final Members members;

    public GroupAdminApi(JdbcClient db, Profiles profiles, Members members) {
        this.members = members;
        this.db = db;
        this.profiles = profiles;
    }

    record Group(long id, String name, long size, boolean canLogin, boolean canAdmin) {}
    record Scope(long managerId, long authorGroupId) {}
    record Directory(List<Group> groups, boolean administrator, String viewerId) {}
    record Rules(List<GroupPolicy> policies, List<Scope> targets, Directory directory) {}
    record Update(GroupPolicy policy, Set<Long> targets) {}
    record NewGroup(String name) {}
    record Account(String id, String username, String nickname, long groupId, long createdAt, boolean official) {}
    record Assignment(long groupId, Long previousGroupId) {}
    record Page(List<Account> items, long total) {}

    @GetMapping("/members/directory")
    Directory directory(Principal actor) {
        var groups = db.sql("""
                SELECT g.id, g.name, COUNT(a.id) AS size, g.can_login, g.can_admin
                FROM member_group g LEFT JOIN member_account a ON a.group_id = g.id
                GROUP BY g.id ORDER BY g.id
                """).query(Group.class).list();
        return new Directory(groups, policyFor(actor.getName()).canGroups(), actor.getName());
    }

    @GetMapping("/groups")
    @Transactional(readOnly = true)
    public Rules groups(Principal actor) {
        return new Rules(db.sql("SELECT * FROM member_group ORDER BY id").query(GroupPolicy.class).list(),
                db.sql("SELECT * FROM moderation_target ORDER BY manager_id, author_group_id").query(Scope.class).list(),
                directory(actor));
    }

    @PostMapping("/groups")
    @Transactional
    public long create(@RequestBody NewGroup input) {
        String name = input.name == null ? "" : input.name.strip();
        if (name.isBlank() || name.length() > 40) throw bad("组名需为 1 至 40 个字符");
        try {
            db.sql("INSERT INTO member_group (name) VALUES (?)").param(name).update();
            long id = db.sql("SELECT LAST_INSERT_ID()").query(Long.class).single();
            return id;
        } catch (DuplicateKeyException duplicate) {
            throw conflict("已有同名用户组");
        }
    }

    @PutMapping("/groups/{id}")
    @Transactional
    public void permissions(@PathVariable long id, @RequestBody Update input, Principal actor) {
        GroupPolicy p = input.policy;
        if (p == null || p.id() != id || input.targets == null) throw bad("请选择用户组和管理范围");
        if (p.dailyTokens() == null || p.dailyTokens() < 0 || p.dailyTokens() > 100_000_000) throw bad("每日 Token 额度应在 0 到 1 亿之间");
        lockGrants(actor, true);
        GroupPolicy original = policy(id);
        if (p.revision() != original.revision()) throw conflict("权限已变更，请刷新后重新设置");
        if (!db.sql("SELECT id FROM member_group").query(Long.class).list().containsAll(input.targets))
            throw bad("审核范围含无效的用户组");
        db.sql("""
                UPDATE member_group SET can_login=?, can_post=?, can_comment=?, can_be_followed=?, can_admin=?,
                    can_moderate=?, can_edit=?, can_publish=?, can_users=?, can_groups=?, can_stats=?, can_chats=?,
                    can_agent=?, official=?, daily_tokens=?, revision=revision+1 WHERE id=?
                """).params(p.canLogin(), p.canPost(), p.canComment(), p.canBeFollowed(), p.canAdmin(), p.canModerate(),
                p.canEdit(), p.canPublish(), p.canUsers(), p.canGroups(),
                p.canStats(), p.canChats(), p.canAgent(), p.official(), p.dailyTokens(), id).update();
        db.sql("DELETE FROM moderation_target WHERE manager_id=?").param(id).update();
        for (long target : input.targets)
            db.sql("INSERT INTO moderation_target VALUES (?, ?)").params(id, target).update();
        requireManager();
        db.sql("""
                DELETE s FROM member_session s JOIN member_account a ON a.id=s.member_id
                WHERE a.group_id=? AND IF(s.admin_login, ?, ?) = FALSE
                """).params(id, p.canAdmin(), p.canLogin()).update();
    }

    @DeleteMapping("/groups/{id}")
    @Transactional
    public void remove(@PathVariable long id, Principal actor) {
        lockGrants(actor, true);
        if (id == 1) throw bad("请保留注册时使用的默认用户组");
        if (db.sql("SELECT EXISTS(SELECT 1 FROM member_account WHERE group_id=?)").param(id).query(Boolean.class).single())
            throw conflict("请先将组内用户移出");
        db.sql("DELETE FROM member_group WHERE id=?").param(id).update();
    }

    @GetMapping("/members")
    Page members(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "0") int page,
                 @RequestParam(defaultValue = "0") long groupId) {
        if (page < 0 || q.length() > 100 || groupId < 0) throw bad("查询参数无效");
        String matched = """
                 FROM member_account a LEFT JOIN member_profile p ON p.member_id = a.id
                 WHERE (:groupId = 0 OR a.group_id = :groupId)
                 AND (LOCATE(:q, a.username) > 0 OR LOCATE(:q, p.nickname) > 0 OR CAST(a.id AS CHAR) = :q)
                """;
        var params = java.util.Map.of("q", q.strip(), "groupId", groupId);
        return new Page(db.sql("SELECT a.id, a.username, p.nickname, a.group_id, a.created_at"
                + ", (SELECT official FROM member_group WHERE id=a.group_id) AS official" + matched
                + " ORDER BY a.created_at DESC, a.id LIMIT 20 OFFSET :offset").params(params).param("offset", page * 20L)
                .query(Account.class).list(), db.sql("SELECT COUNT(*)" + matched).params(params).query(Long.class).single());
    }

    record ResetPassword(String password, String confirmPassword) {}

    @PutMapping("/members/{id}/password")
    @Transactional
    public void reset(@PathVariable String id, @RequestBody ResetPassword input, Principal actor) {
        Profiles.requireId(id);
        lockGrants(actor, true);
        if (!policyFor(actor.getName()).canUsers()) throw forbidden();
        if (actor.getName().equals(id)) throw bad("请在个人设置中修改自己的密码");
        groupOf(id, true);
        members.resetPassword(id, input.password, input.confirmPassword);
    }

    @GetMapping("/members/profile-options")
    ProfileOptions options() { return ProfileOptions.current(); }

    @GetMapping("/members/{id}/profile")
    Profiles.Settings profile(@PathVariable String id) {
        Profiles.requireId(id);
        return profiles.settings(id);
    }

    @PutMapping("/members/{id}/profile")
    @Transactional
    public Profiles.Settings save(@PathVariable String id, @RequestBody Profiles.Settings input, Principal actor) {
        Profiles.requireId(id);
        lockGrants(actor, false);
        if (policy(groupOf(id, true)).canAdmin() && !policyFor(actor.getName()).canGroups()) throw forbidden();
        // The profile editor never changes an owner's privacy choices or uploaded avatar.
        var previous = profiles.settings(id);
        return profiles.save(id, new Profiles.Settings(input.nickname(), input.bio(), previous.avatarUrl(),
                input.email(), input.phone(), input.gender(), input.country(), input.region(), input.address(), input.birthday(),
                previous.publicLikes(), previous.publicBookmarks()));
    }

    @PutMapping("/members/{id}")
    @Transactional
    public void assign(@PathVariable String id, @RequestBody Assignment input, Principal actor) {
        Profiles.requireId(id);
        lockGrants(actor, false);
        long old = groupOf(id, true);
        if (input.previousGroupId != null && input.previousGroupId != old) throw conflict("用户组已变更，请刷新后重试");
        GroupPolicy next = policy(input.groupId);
        if (!policyFor(actor.getName()).canGroups() && (policy(old).canAdmin() || next.canAdmin()))
            throw forbidden();
        db.sql("UPDATE member_account SET group_id = ? WHERE id = ?").params(input.groupId, id).update();
        requireManager();
        db.sql("DELETE FROM member_session WHERE member_id=? AND IF(admin_login, ?, ?) = FALSE")
                .params(id, next.canAdmin(), next.canLogin()).update();
    }

    private GroupPolicy policyFor(String id) {
        return db.sql("SELECT g.* FROM member_group g JOIN member_account a ON a.group_id=g.id WHERE a.id=?")
                .param(id).query(GroupPolicy.class).single();
    }

    // Serialize membership and grant changes before reading the effective policy.
    private void lockGrants(Principal actor, boolean groups) {
        db.sql("SELECT id FROM member_group ORDER BY id FOR UPDATE").query(Long.class).list();
        var current = policyFor(actor.getName());
        if (!current.canAdmin() || !(groups ? current.canGroups() : current.canUsers())) throw forbidden();
    }

    private void requireManager() {
        if (!db.sql("""
                SELECT EXISTS(SELECT 1 FROM member_account a JOIN member_group g ON g.id=a.group_id
                    WHERE g.can_admin AND g.can_groups AND a.password_hash REGEXP '^[0-9a-fA-F]{32}:[0-9a-fA-F]{128}$')
                """).query(Boolean.class).single())
            throw conflict("请先将后台登录和用户组管理权限授予其他可用账号，再保存本次修改。");
    }

    private GroupPolicy policy(long id) {
        return db.sql("SELECT * FROM member_group WHERE id=? FOR UPDATE").param(id)
                .query(GroupPolicy.class).optional().orElseThrow(() -> missing());
    }

    private long groupOf(String id, boolean lock) {
        return db.sql("SELECT group_id FROM member_account WHERE id = ?" + (lock ? " FOR UPDATE" : ""))
                .param(id).query(Long.class).optional().orElseThrow(() -> missing());
    }

    private static ResponseStatusException forbidden() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "缺少相应的用户或用户组管理权限");
    }
}
