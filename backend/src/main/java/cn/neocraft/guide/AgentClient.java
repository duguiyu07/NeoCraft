package cn.neocraft.guide;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.locks.ReentrantLock;

import static cn.neocraft.guide.GuideContract.*;

@Component
public class AgentClient {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final ObjectMapper json;
    private final String baseUrl;
    private final String key;
    private final Clock clock;
    private final ReentrantLock probeLock = new ReentrantLock();
    private volatile Status known = new Status(false, "unavailable", "");
    private volatile long nextProbe;

    public AgentClient(ObjectMapper json, Clock clock, @Value("${site.agent-url}") String baseUrl,
                       @Value("${site.agent-key}") String key) {
        this.json = json;
        this.clock = clock;
        this.baseUrl = baseUrl;
        this.key = key;
    }

    public String providerId() { return status().providerId(); }

    Status status() {
        if (clock.millis() < nextProbe) return known;
        probeLock.lock();
        try {
            if (clock.millis() < nextProbe) return known;
            try {
                HttpResponse<String> response = http.send(request("/internal/guide/ready", 1200).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() != 200) throw new IllegalStateException("Agent readiness unavailable");
                Status current = json.readValue(response.body(), Status.class);
                if (current.providerId() == null || current.providerId().length() > 120
                        || !current.providerId().matches("(?:mock|off|https://[a-z0-9.-]+(?::[0-9]{1,5})?)")) {
                    throw new IllegalStateException("Invalid Agent provider");
                }
                known = current;
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                known = new Status(false, known.providerId(), known.provider());
            } catch (Exception error) {
                known = new Status(false, known.providerId(), known.provider());
            }
            nextProbe = clock.millis() + 1500;
            return known;
        } finally {
            probeLock.unlock();
        }
    }

    CompletableFuture<HttpResponse<String>> reply(AgentRequest agent) {
        long budget = Math.max(1, agent.deadlineAt() - clock.millis());
        HttpRequest request = request("/internal/guide/reply", budget).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(agent))).build();
        return http.sendAsync(request, HttpResponse.BodyHandlers.ofString());
    }

    Result result(HttpResponse<String> response) throws TimeoutException {
        if (response.statusCode() == 412) {
            nextProbe = 0;
            throw new ProviderChanged();
        }
        if (response.statusCode() == 429) throw new BudgetExceeded();
        if (response.statusCode() == 504) throw new TimeoutException("Agent deadline exceeded");
        if (response.statusCode() != 200 || response.body().length() > 30_000) {
            throw new IllegalStateException("Agent request failed");
        }
        return json.readValue(response.body(), Result.class);
    }

    void cancel(java.util.UUID trace) {
        http.sendAsync(request("/internal/guide/requests/" + trace, 1000).DELETE().build(),
                HttpResponse.BodyHandlers.discarding()).orTimeout(1000, TimeUnit.MILLISECONDS).exceptionally(error -> null);
    }

    static class BudgetExceeded extends RuntimeException {}
    static class ProviderChanged extends RuntimeException {}

    TextCards.Generation textCard(String title, String body) {
        HttpRequest call = request("/internal/guide/text-card", 12000).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("title", title, "body", body))))
                .build();
        try {
            HttpResponse<String> response = http.send(call, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200 || response.body().length() > 8000) {
                throw new IllegalStateException("Text card unavailable");
            }
            return json.readValue(response.body(), TextCards.Generation.class);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Text card interrupted", error);
        } catch (IOException error) {
            throw new IllegalStateException("Text card request failed", error);
        }
    }

    <T> T retrieval(String operation, Object payload, Class<T> type, long timeout) {
        var call = request("/internal/guide/" + operation, timeout).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload))).build();
        try {
            var response = http.send(call, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new IllegalStateException("Retrieval unavailable");
            return json.readValue(response.body(), type);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Retrieval interrupted", e);
        } catch (IOException e) {
            throw new IllegalStateException("Retrieval unavailable", e);
        }
    }

    private HttpRequest.Builder request(String path, long timeout) {
        return HttpRequest.newBuilder(URI.create(baseUrl + path)).timeout(Duration.ofMillis(timeout))
                .header("Authorization", "Bearer " + key);
    }
}

