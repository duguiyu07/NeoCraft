package cn.neocraft.game;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class PaperTest {
    @Test void everyBoardHasTheAdvertisedShortestPath() {
        int id = 0;
        for (var board : Paper.LEVELS) {
            assertEquals(++id, board.id());
            assertTrue(board.petals() <= 16 && board.par() <= board.limit());
            var queue = new ArrayDeque<Integer>();
            int[] distance = new int[1 << board.petals()];
            Arrays.fill(distance, -1);
            distance[0] = 0;
            queue.add(0);
            while (!queue.isEmpty()) {
                int mask = queue.remove();
                for (int i = 0; i < board.petals(); i++) {
                    int next = board.toggle(mask,i);
                    if (distance[next] < 0) {
                        distance[next] = distance[mask]+1;
                        queue.add(next);
                    }
                }
            }
            assertEquals(board.par(), distance[board.goal()]);
        }
    }

    @Test void verifiesTapsAndPalette() {
        new Paper.Attempt("1",0L,1,List.of(0,3),"jade").verify();
        for (var moves : List.of(List.of(0,2),List.of(0,6),List.of(0,3,2,2,1,1))) {
            assertThrows(ResponseStatusException.class, () -> new Paper.Attempt("1",0L,1,moves,"jade").verify());
        }
        assertThrows(ResponseStatusException.class, () -> new Paper.Attempt("1",0L,1,List.of(0,3),"script").verify());
    }
}
