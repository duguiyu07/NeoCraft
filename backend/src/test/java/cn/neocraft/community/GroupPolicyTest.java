package cn.neocraft.community;

import org.junit.jupiter.api.Test;
import java.util.List;
import static cn.neocraft.security.SecurityConfig.*;
import static org.junit.jupiter.api.Assertions.*;

class GroupPolicyTest {
    private GroupPolicy custom(boolean login, boolean backend) {
        return new GroupPolicy(18, "值班", 1, login, true, true, true, backend,
                true, false, false, false, false, true, false, false, false, 20000);
    }

    @Test
    void customRoleUsesOnlyExplicitGrants() {
        assertEquals(List.of(MODERATE, STATS), custom(true, true).authorities());
    }

    @Test
    void loginAndBackendAreIndependentPrerequisites() {
        assertFalse(custom(false, true).authorities().isEmpty());
        assertTrue(custom(true, false).authorities().isEmpty());
    }
}
