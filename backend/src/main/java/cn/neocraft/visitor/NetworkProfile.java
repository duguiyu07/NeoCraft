package cn.neocraft.visitor;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

@Component
public class NetworkProfile {
    private final List<Range> campus;
    private final List<Range> proxies;
    private final List<Range> regions;

    public NetworkProfile(@Value("${site.campus-cidrs}") String campus, @Value("${site.trusted-proxy}") String proxies,
                          @Value("${site.geoip-file}") String geoip, ObjectMapper json) throws IOException {
        this.campus = ranges(campus);
        this.proxies = ranges(proxies);
        this.regions = geoip.isBlank() ? List.of()
                : json.readValue(Files.readAllBytes(Path.of(geoip)), new TypeReference<List<Region>>() {}).stream()
                    .map(region -> range(region.cidr(), region.region())).sorted(Comparator.comparingInt(Range::bits).reversed()).toList();
    }

    public Client identify(HttpServletRequest request) {
        InetAddress address = ip(request.getRemoteAddr());
        if (matches(proxies, address)) {
            InetAddress proxied = ip(request.getHeader("X-Guide-Client-IP"));
            if (proxied != null) address = proxied;
        }
        String region = "未知";
        if (address != null) {
            for (Range range : regions) {
                if (range.matches(address.getAddress())) {
                    region = range.label();
                    break;
                }
            }
        }
        String agent = request.getHeader("User-Agent");
        if (agent == null) agent = "";
        agent = agent.substring(0, Math.min(512, agent.length()));
        String browser = regex(agent, "Edg(?:e|A|iOS)?/") ? "Edge" : regex(agent, "Firefox|FxiOS") ? "Firefox"
                : regex(agent, "Chrome|CriOS|Chromium") ? "Chrome" : regex(agent, "Safari") ? "Safari" : "未知";
        String os = regex(agent, "iPhone|iPad|iPod") ? "iOS" : regex(agent, "Android") ? "Android"
                : regex(agent, "Windows") ? "Windows" : regex(agent, "Mac OS") ? "macOS" : regex(agent, "Linux") ? "Linux" : "未知";
        String device = regex(agent, "iPad|Tablet|Android(?!.*Mobile)") ? "平板"
                : "?1".equals(request.getHeader("Sec-CH-UA-Mobile")) || regex(agent, "Mobile|iPhone") ? "手机"
                : os.equals("未知") ? "未知" : "电脑";
        return new Client(address == null ? "unknown" : address.getHostAddress(), matches(campus, address), region, browser, os, device);
    }

    private static boolean regex(String text, String pattern) {
        return Pattern.compile(pattern, Pattern.CASE_INSENSITIVE).matcher(text).find();
    }

    private static List<Range> ranges(String cidrs) {
        return Arrays.stream(cidrs.strip().split("[\\s,]+")).filter(token -> !token.isBlank())
                .map(cidr -> range(cidr, "")).toList();
    }

    private static Range range(String cidr, String label) {
        String[] parts = cidr.split("/", -1);
        InetAddress ip = parts.length == 2 ? ip(parts[0]) : null;
        int bits = ip == null ? -1 : Integer.parseInt(parts[1]);
        if (ip == null || bits < 1 || bits > ip.getAddress().length * 8 || label.length() > 40) {
            throw new IllegalArgumentException("Invalid guide CIDR");
        }
        return new Range(ip.getAddress(), bits, label);
    }

    private static boolean matches(List<Range> ranges, InetAddress address) {
        return address != null && ranges.stream().anyMatch(range -> range.matches(address.getAddress()));
    }

    private static InetAddress ip(String value) {
        if (value == null || value.length() > 64) return null;
        String text = value.strip();
        if (!(text.matches("[0-9]{1,3}(?:\\.[0-9]{1,3}){3}") || text.contains(":") && text.matches("[0-9a-fA-F:.]+"))) return null;
        try {
            return InetAddress.getByName(text);
        } catch (UnknownHostException error) {
            return null;
        }
    }

    public record Client(String address, boolean campus, String region, String browser, String os, String device) {}
    private record Region(String cidr, String region) {}
    private record Range(byte[] value, int bits, String label) {
        boolean matches(byte[] address) {
            if (address.length != value.length) return false;
            int bytes = bits / 8;
            for (int i = 0; i < bytes; i++) if (address[i] != value[i]) return false;
            return bits % 8 == 0 || ((address[bytes] ^ value[bytes]) & (0xff << (8 - bits % 8))) == 0;
        }
    }
}

