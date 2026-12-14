package cn.neocraft.game;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

class GameStoreTest {
    @Test void designsRoundTripAsSmallBoundedParameters() {
        assertEquals("0,24,12", new GameStore.Design("flower",List.of(0,24,12),5).encode());
        for (var bad : List.of(
                new GameStore.Design("unknown",List.of(1),1),
                new GameStore.Design("ring",List.of(1),0),
                new GameStore.Design("ring",List.of(1),6),
                new GameStore.Design("ring",List.of(1,1),2),
                new GameStore.Design("star",List.of(),2),
                new GameStore.Design("star",List.of(25),2),
                new GameStore.Design("flower",List.of(-1),4))) {
            assertThrows(ResponseStatusException.class,bad::encode);
        }
    }
}
