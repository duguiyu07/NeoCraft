package cn.neocraft.guide;

import cn.neocraft.visitor.PrivacyStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "RUN_SERVICE_IT", matches = "1")
class QuotaRedisTest {
    @Test
    void holdsAndReleasesTheLastSlotAndDeduplicatesAcrossMidnight() {
        int port = Integer.parseInt(System.getenv().getOrDefault("REDIS_PORT", "6379"));
        String host = System.getenv().getOrDefault("REDIS_HOST", "127.0.0.1");
        var connections = new LettuceConnectionFactory(new RedisStandaloneConfiguration(host, port));
        connections.afterPropertiesSet();
        try {
            var redis = new StringRedisTemplate(connections);
            var privacy = new PrivacyStore(null, Clock.systemUTC(), "isolated-unit-test-placeholder-signing-key", "2026-12-09");
            var quota = new RedisQuota(redis, privacy);
            String uid = UUID.randomUUID().toString();
            long midnight = Instant.parse("2026-12-09T16:00:00Z").toEpochMilli();
            UUID id = UUID.randomUUID();
            var first = quota.reservation(uid, 100, id, UUID.randomUUID(), midnight - 20);
            var next = quota.reservation(uid, 100, UUID.randomUUID(), UUID.randomUUID(), midnight - 10);
            assertEquals(100, quota.reserve(first));
            assertEquals(-1, quota.reserve(next));
            var duplicate = quota.reservation(uid, 100, id, UUID.randomUUID(), midnight);
            assertEquals(-1, quota.reserve(duplicate));
            quota.release(first);
            assertEquals(100, quota.reserve(next));
            assertFalse(quota.settle(first, 10, midnight));
            assertFalse(quota.settle(next, 101, midnight));
            assertTrue(quota.settle(next, 82, midnight));
            assertEquals(-2, quota.reserve(next));
            assertEquals(18, quota.remaining(first));
            assertEquals(100, quota.remaining(duplicate));
            assertEquals(0, quota.reserve(quota.reservation(uid, 80, id, UUID.randomUUID(), midnight - 1)));
            assertEquals(18, quota.reserve(first));
            assertTrue(quota.settle(first, 18, midnight));
            assertEquals(-2, quota.reserve(duplicate));
            assertEquals(0, quota.remaining(first));
            quota.release(first);
            quota.release(first);
            assertEquals(18, quota.remaining(first));
            assertEquals(100, quota.remaining(quota.reservation(uid + "2", 100, id, UUID.randomUUID(), midnight - 1)));
        } finally {
            connections.destroy();
        }
    }
}
