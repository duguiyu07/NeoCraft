package cn.neocraft.guide;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import cn.neocraft.operations.OperationsStore;
import cn.neocraft.visitor.PrivacyStore;

@Component
public class RedisQuota {
    private static final long LEASE_MS = 45_000;
    private static final long DAY_MS = Duration.ofDays(1).toMillis();
    // Reserve the remaining balance exclusively for one call per account/day.
    // The request key spans midnight. A stale completion cannot touch a newer lease.
    private static final DefaultRedisScript<Long> RESERVE = script("""
            local state = redis.call('GET', KEYS[1])
            if state and string.sub(state, 1, 5) == 'done:' then return -2 end
            if state or redis.call('EXISTS', KEYS[2]) == 1 then return -1 end
            local available = tonumber(ARGV[1]) - tonumber(redis.call('GET', KEYS[3]) or '0')
            if available <= 0 then return 0 end
            redis.call('PSETEX', KEYS[1], ARGV[2], ARGV[3])
            redis.call('PSETEX', KEYS[2], ARGV[2], ARGV[3])
            return available
            """);
    private static final DefaultRedisScript<Long> SETTLE = script("""
            if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
            local used = tonumber(redis.call('GET', KEYS[3]) or '0')
            if used + tonumber(ARGV[2]) > tonumber(ARGV[4]) then return 0 end
            redis.call('INCRBY', KEYS[3], ARGV[2])
            redis.call('PEXPIRE', KEYS[3], ARGV[3])
            redis.call('PSETEX', KEYS[1], ARGV[3], 'done:' .. ARGV[1] .. ':' .. ARGV[2])
            redis.call('DEL', KEYS[2])
            return 1
            """);
    private static final DefaultRedisScript<Long> RELEASE = script("""
            local state = redis.call('GET', KEYS[1])
            local prefix = 'done:' .. ARGV[1] .. ':'
            if state == ARGV[1] then
                if redis.call('GET', KEYS[2]) == ARGV[1] then redis.call('DEL', KEYS[2]) end
            elseif state and string.sub(state, 1, #prefix) == prefix then
                local cost = tonumber(string.sub(state, #prefix + 1))
                if tonumber(redis.call('GET', KEYS[3]) or '0') >= cost then redis.call('DECRBY', KEYS[3], cost) end
            else return 0 end
            redis.call('DEL', KEYS[1])
            return 1
            """);
    private final StringRedisTemplate redis;
    private final PrivacyStore privacy;

    public RedisQuota(StringRedisTemplate redis, PrivacyStore privacy) {
        this.redis = redis;
        this.privacy = privacy;
    }

    Reservation reservation(String uid, int limit, UUID id, UUID trace, long now) {
        Day day = day(now);
        String account = "neocraft:tokens:{" + privacy.digest("member:" + uid) + "}:";
        String bucket = account + day.date();
        return new Reservation(List.of(account + "request:" + id, bucket + ":lease", bucket + ":used"),
                trace.toString(), day, limit, privacy.digest("usage:" + day.date() + ":" + uid));
    }

    int reserve(Reservation r) {
        Long result = redis.execute(RESERVE, r.keys(), number(r.limit()), number(LEASE_MS), r.trace());
        if (result == null) throw new IllegalStateException("Redis returned an empty reservation");
        return result.intValue();
    }

    boolean settle(Reservation r, long tokens, long now) {
        if (tokens < 0 || tokens > r.limit()) return false;
        return Long.valueOf(1).equals(redis.execute(SETTLE, r.keys(), r.trace(), number(tokens),
                number(ttl(r.day(), now)), number(r.limit())));
    }

    void release(Reservation r) {
        redis.execute(RELEASE, r.keys(), r.trace());
    }

    int remaining(Reservation r) {
        String used = redis.opsForValue().get(r.keys().get(2));
        return Math.max(0, r.limit() - (used == null ? 0 : Integer.parseInt(used)));
    }

    static Day day(long time) {
        LocalDate date = OperationsStore.day(time);
        long reset = date.plusDays(1).atStartOfDay(OperationsStore.SHANGHAI).toInstant().toEpochMilli();
        return new Day(date, reset);
    }

    private static long ttl(Day day, long now) {
        return Math.max(LEASE_MS, day.resetAt() + DAY_MS - now);
    }

    private static String number(long number) {
        return Long.toString(number);
    }

    private static DefaultRedisScript<Long> script(String lua) {
        return new DefaultRedisScript<>(lua, Long.class);
    }

    record Day(LocalDate date, long resetAt) {}
    record Reservation(List<String> keys, String trace, Day day, int limit, String accountKey) {}
}
