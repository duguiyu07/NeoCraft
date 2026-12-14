package cn.neocraft.game;

import java.time.Clock;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;

@Service
class GameStore {
    record Location(String scene, int x, int y, long version) {}
    record Design(String pattern, List<Integer> knots, int dips) {
        String encode() {
            if (!("flower".equals(pattern) || "ring".equals(pattern) || "star".equals(pattern))
                    || dips < 1 || dips > 5 || knots == null || knots.isEmpty() || knots.size() > 25
                    || knots.stream().anyMatch(i -> i == null || i < 0 || i >= 25)
                    || knots.stream().distinct().count() != knots.size()) throw bad("请检查扎结位置与浸染次数");
            return knots.stream().map(Object::toString).collect(Collectors.joining(","));
        }
    }
    record Cloth(long revision, Design design, long createdAt) {}
    record Save(String member, long revision, int xp, Location location, String stage, int cotton,
                boolean collected, int count, List<Cloth> creations,
                List<Paper.Level> levels, List<Paper.Work> paper) {}

    private final JdbcClient db;
    private final Clock clock;

    GameStore(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    List<Cloth> creations(String id, long before) {
        return db.sql("""
                SELECT * FROM game_creation WHERE member_id=? AND revision<? ORDER BY revision DESC LIMIT 12
                """).params(id, before).query((r, i) -> new Cloth(r.getLong("revision"),
                new Design(r.getString("pattern"), Arrays.stream(r.getString("knots").split(","))
                        .map(Integer::parseInt).toList(), r.getInt("dips")), r.getLong("created_at"))).list();
    }

    @Transactional(readOnly = true)
    public Save read(String id) {
        var works = creations(id, Long.MAX_VALUE);
        var paper = db.sql("SELECT level_id,best,palette FROM game_paper WHERE member_id=? ORDER BY revision DESC")
                .param(id).query((r,i) -> new Paper.Work(r.getInt(1),r.getInt(2),r.getString(3))).list();
        return db.sql("""
                SELECT p.*, q.stage, i.quantity, c.collected_at,
                    (SELECT COUNT(*) FROM game_creation WHERE member_id=p.member_id) AS total
                FROM game_player p
                LEFT JOIN game_inventory i ON i.member_id=p.member_id AND i.item='cotton'
                LEFT JOIN game_quest_progress q ON q.member_id=p.member_id AND q.quest='indigo'
                LEFT JOIN game_collection c ON c.member_id=p.member_id AND c.craft='bai-tie-dye'
                WHERE p.member_id=?
                """).param(id).query((r, i) -> new Save(id, r.getLong("revision"), r.getInt("xp"),
                new Location(r.getString("scene"), r.getInt("x"), r.getInt("y"), r.getLong("location_version")),
                r.getString("stage") == null ? "new" : r.getString("stage"), r.getInt("quantity"),
                r.getObject("collected_at") != null, r.getInt("total"), works, Paper.LEVELS, paper)).optional()
                .orElse(new Save(id, 0, 0, new Location("town", 800, 680, 0), "new", 0, false, 0, works, Paper.LEVELS, paper));
    }

    // Lock one account before reading any related progress. Location saves do not invalidate quest commands.
    private void lock(String id) {
        db.sql("INSERT INTO game_player(member_id) VALUES (?) ON DUPLICATE KEY UPDATE member_id=member_id")
                .param(id).update();
    }

    @Transactional
    public Location move(String id, Location point) {
        if (point == null || !("town".equals(point.scene) || "studio".equals(point.scene) || "paper".equals(point.scene))
                || point.x < 0 || point.x > 1600 || point.y < 0 || point.y > 900) throw bad("地点无效");
        lock(id);
        int rows = db.sql("""
                UPDATE game_player SET scene=?,x=?,y=?,location_version=location_version+1
                WHERE member_id=? AND location_version=?
                """).params(point.scene, point.x, point.y, id, point.version).update();
        if (rows != 1) throw conflict("其他窗口已更新位置，请刷新");
        return new Location(point.scene, point.x, point.y, point.version + 1);
    }

    @Transactional
    public Save advance(String id, Long revision, String action, Design design) {
        lock(id);
        Save s = read(id);
        if (revision == null || s.revision != revision) throw conflict("进度已更新，请刷新查看存档");
        long now = clock.millis();
        String stage = s.stage;
        int cotton = s.cotton;
        int reward = 0;
        switch (action) {
            case "accept" -> {
                require(stage.equals("new"));
                stage = "accepted";
            }
            case "collect" -> {
                require((stage.equals("accepted") || stage.equals("done")) && cotton == 0);
                cotton = 1;
                if (!stage.equals("done")) stage = "supplied";
            }
            case "learn" -> {
                require(stage.equals("supplied") && cotton == 1);
                stage = "taught";
            }
            case "craft" -> {
                require(cotton == 1 && (stage.equals("taught") || stage.equals("done")));
                if (design == null) throw bad("请先完成扎染");
                String knots = design.encode();
                db.sql("INSERT INTO game_creation(member_id,revision,pattern,knots,dips,created_at) VALUES (?,?,?,?,?,?)")
                        .params(id, revision + 1, design.pattern, knots, design.dips, now).update();
                cotton = 0;
                if (!s.collected) {
                    db.sql("INSERT INTO game_collection(member_id,craft,collected_at) VALUES (?,'bai-tie-dye',?)")
                            .params(id, now).update();
                    stage = "crafted";
                }
            }
            case "complete" -> {
                require(stage.equals("crafted") && s.collected);
                reward = 100;
                db.sql("INSERT INTO game_reward_log(member_id,quest,xp,awarded_at) VALUES (?,'indigo',?,?)")
                        .params(id, reward, now).update();
                stage = "done";
            }
            default -> throw bad("未知任务");
        }
        db.sql("UPDATE game_player SET xp=xp+?,revision=revision+1 WHERE member_id=?").params(reward,id).update();
        db.sql("""
                INSERT INTO game_quest_progress(member_id,quest,stage) VALUES (?,'indigo',?)
                ON DUPLICATE KEY UPDATE stage=?
                """).params(id,stage,stage).update();
        db.sql("""
                INSERT INTO game_inventory(member_id,item,quantity) VALUES (?,'cotton',?)
                ON DUPLICATE KEY UPDATE quantity=?
                """).params(id,cotton,cotton).update();
        return read(id);
    }

    @Transactional
    public Save paper(String id, Paper.Attempt attempt) {
        attempt.verify();
        lock(id);
        Save current = read(id);
        if (attempt.revision() == null || attempt.revision() != current.revision)
            throw conflict("进度已更新，请刷新查看存档");
        int level = attempt.level();
        if (level > 1 && current.paper.stream().noneMatch(w -> w.level() == level - 1))
            throw conflict("请先完成上一幅窗花");
        boolean first = current.paper.stream().noneMatch(w -> w.level() == level);
        int xp = first ? 20 * level : 0;
        if (first) {
            db.sql("INSERT INTO game_reward_log(member_id,quest,xp,awarded_at) VALUES (?,?,?,?)")
                    .params(id,"paper-"+level,xp,clock.millis()).update();
            if (level == 1) db.sql("INSERT INTO game_collection(member_id,craft,collected_at) VALUES (?,'yuxian-paper',?)")
                    .params(id,clock.millis()).update();
        }
        db.sql("""
                INSERT INTO game_paper(member_id,level_id,best,palette,revision) VALUES (?,?,?,?,?)
                ON DUPLICATE KEY UPDATE best=LEAST(best,?),palette=?,revision=?
                """).params(id,level,attempt.moves().size(),attempt.palette(),current.revision+1,
                        attempt.moves().size(),attempt.palette(),current.revision+1).update();
        db.sql("UPDATE game_player SET revision=revision+1,xp=xp+? WHERE member_id=?").params(xp,id).update();
        return read(id);
    }

    private static void require(boolean valid) {
        if (!valid) throw conflict("材料或任务进度不符，请查看当前委托");
    }
}
