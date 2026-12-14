package cn.neocraft.game;

import java.util.List;

import static cn.neocraft.api.ApiErrors.bad;

/** The server supplies the board and replays the taps, never trusting a client score. */
final class Paper {
    record Level(int id, String name, int petals, List<Integer> offsets, int goal, int par, int limit) {
        int toggle(int mask, int tap) {
            for (int offset : offsets) mask ^= 1 << Math.floorMod(tap + offset, petals);
            return mask;
        }
    }

    // Stable IDs. Each goal is a clockwise bit mask starting at the 12 o'clock petal.
    static final List<Level> LEVELS = List.of(
            new Level(1, "六瓣迎春", 6, List.of(-1,0,1), 63, 2, 4),
            new Level(2, "月隐海棠", 8, List.of(-1,0,1), 239, 3, 5),
            new Level(3, "隔枝双喜", 10, List.of(-2,0,2), 473, 4, 6),
            new Level(4, "镜里莲开", 12, List.of(-1,0,1,6), 797, 5, 7),
            new Level(5, "万家灯火", 14, List.of(-1,0,1,7), 11103, 7, 9)
    );

    record Work(int level, int best, String palette) {}
    record Attempt(String member, Long revision, int level, List<Integer> moves, String palette) {
        void verify() {
            if (level < 1 || level > LEVELS.size() || palette == null ||
                    !List.of("peony", "jade", "plum").contains(palette)) throw bad("窗花或点染配色无效");
            Level board = LEVELS.get(level - 1);
            if (moves == null || moves.isEmpty() || moves.size() > board.limit) throw bad("请在步数内完成镂刻");
            int mask = 0;
            for (Integer tap : moves) {
                if (tap == null || tap < 0 || tap >= board.petals) throw bad("花瓣位置无效");
                mask = board.toggle(mask, tap);
            }
            if (mask != board.goal) throw bad("镂空位置和样图不符");
        }
    }
}
