package cn.neocraft.content;

import cn.neocraft.App;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static cn.neocraft.content.ContentData.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

@SpringBootTest(classes = App.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "site.content-seed=../test/content-data", "site.content-root=${IT_CONTENT_ROOT:../.tools/v031/itest-content}", "site.timeout-ms=3500", "site.origin=http://localhost:5280",
        "site.demo-events=false", "site.trusted-proxy=127.0.0.1/32"
})
@EnabledIfEnvironmentVariable(named = "RUN_SERVICE_IT", matches = "1")
class ServiceIntegrationTest {
    private static final CountDownLatch AGENT_RUNNING = new CountDownLatch(1);
    private static final CountDownLatch AGENT_CANCELLED = new CountDownLatch(1);
    private static final java.util.concurrent.atomic.AtomicReference<String> RUNNING_TRACE = new java.util.concurrent.atomic.AtomicReference<>();
    private static HttpServer agent;
    private static final java.util.concurrent.atomic.AtomicInteger CLIENTS = new java.util.concurrent.atomic.AtomicInteger();
    // Each scenario simulates a different household. Accounts inside it share the same IP.
    private final String address = "192.0.2." + CLIENTS.incrementAndGet();
    @LocalServerPort int port;
    @Autowired ObjectMapper json;
    @Autowired ContentService content;
    @Autowired JdbcClient db;
    @Autowired TransactionTemplate tx;
    @MockitoSpyBean ContentStorage storage;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    @DynamicPropertySource
    static void agentProperties(DynamicPropertyRegistry registry) throws IOException {
        agent = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        agent.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        agent.createContext("/internal/guide/ready", request ->
                answer(request, 200, "{\"ready\":true,\"providerId\":\"mock\",\"provider\":\"测试模型\"}"));
        agent.createContext("/internal/guide/requests/", request -> {
            if (request.getRequestURI().getPath().equals("/internal/guide/requests/" + RUNNING_TRACE.get())) AGENT_CANCELLED.countDown();
            answer(request, 204, "");
        });
        agent.createContext("/internal/guide/reply", request -> {
            String body = new String(request.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            if (body.contains("slow-test")) {
                RUNNING_TRACE.set(new ObjectMapper().readTree(body).get("traceId").asString());
                AGENT_RUNNING.countDown();
                try {
                    AGENT_CANCELLED.await(3, TimeUnit.SECONDS);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                }
            }
            if (body.contains("token-fixture")) {
                answer(request, 200, """
                        {"text":"木窗。\\n\\n留白。","outcome":"conversation","suggestions":["窗外呢？","留白呢？"],
                         "usage":{"inputTokens":304,"outputTokens":126}}
                        """);
                return;
            }
            String response = body.contains("bad-action")
                    ? "{\"text\":\"结果\",\"outcome\":\"matched\",\"action\":{\"kind\":\"post\",\"id\":\"private-draft\",\"label\":\"草稿\"}}"
                    : "{\"text\":\"结果\",\"outcome\":\"conversation\",\"usage\":{\"inputTokens\":80,\"outputTokens\":20}}";
            answer(request, 200, response);
        });
        agent.start();
        registry.add("site.agent-url", () -> "http://127.0.0.1:" + agent.getAddress().getPort());
    }

    @AfterAll
    static void stopAgent() {
        if (agent != null) agent.stop(0);
    }

    @Test
    void failedFilesAndCommitPreservePreviousPublication() throws Exception {
        String slug = "transaction-test-" + UUID.randomUUID().toString().substring(0, 8);
        Detail first = content.save("post", slug, null, document(slug, "公开版本"), "1");
        content.publish("post", slug, first.revision(), "1");
        doThrow(new IOException("test disk failure")).when(storage).save(startsWith("post/" + slug + "/"), any(byte[].class));
        try {
            assertThrows(IOException.class,
                    () -> content.save("post", slug, first.revision(), document(slug, "写入失败"), "1"));
            assertEquals(first.revision(), content.adminDetail("post", slug).draft().revision());
        } finally {
            reset(storage);
        }
        Detail draft = content.save("post", slug, first.revision(), document(slug, "待发布"), "1");
        assertThrows(IllegalStateException.class, () -> tx.executeWithoutResult(transaction -> {
            try {
                content.publish("post", slug, draft.revision(), "1");
            } catch (IOException error) {
                throw new AssertionError(error);
            }
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void beforeCommit(boolean readOnly) {
                    throw new IllegalStateException("simulated database commit failure");
                }
            });
        }));
        assertEquals(first.revision(), content.published("post", slug).revision());
        assertEquals(first.revision(), content.list("post", null, null, "公开版本").stream()
                .filter(item -> item.slug().equals(slug)).findFirst().orElseThrow().revision());

        assertFalse(content.adminDetail("post", slug).history().stream()
                .anyMatch(row -> "publish".equals(row.operation()) && draft.revision().equals(row.revision())));
        content.unpublish("post", slug, first.revision(), "1");
    }

    @Autowired cn.neocraft.operations.OperationsStore operations;
    @Autowired cn.neocraft.community.Posts posts;

    @Test
    void communityShowsOnlyThePublishedOfficialCard() throws Exception {
        String slug = "card-" + UUID.randomUUID();
        Detail first = content.save("post", slug, null, document(slug, "第一版"), "1");
        content.publish("post", slug, first.revision(), "1");
        String result = json.writeValueAsString(Map.of("text", "第一版摘要", "highlights", List.of()));
        assertEquals(1, db.sql("UPDATE post_text_card SET result_json=?, due_at=NULL WHERE content_id=? AND revision=?")
                .params(result, slug, first.revision()).update());
        Detail second = content.save("post", slug, first.revision(), document(slug, "第二版"), "1");
        var card = posts.published(slug, null).card();
        assertNotNull(card);
        assertEquals("第一版摘要", card.text());
        content.publish("post", slug, second.revision(), "1");
        // Simulate an obsolete result still being present when the new revision is read.
        db.sql("UPDATE post_text_card SET result_json=?, revision=?, due_at=NULL WHERE content_id=?")
                .params(result, first.revision(), slug).update();
        assertNull(posts.published(slug, null).card());
        content.unpublish("post", slug, second.revision(), "1");
    }

    @Test
    void settledModelTokensMatchBalanceAndAdminTotals() throws Exception {
        var member = register();
        String cookie = member.cookie();
        // Only pre-existing, opted-in accounts have a separate operations transcript.
        var prefs = json.readTree(send("/api/visitor","GET",null,cookie,null).body());
        String policy = prefs.get("policy").asString();
        db.sql("""
                INSERT INTO visitor_preference(id, member_id, ai, analytics, ai_policy, stats_policy, ai_rev, analytics_rev, updated_at)
                VALUES (?, ?, TRUE, TRUE, ?, ?, 1, 1, ?)
                """).params("a".repeat(64),member.id,policy,policy.substring(0,policy.indexOf('|')),System.currentTimeMillis()).update();
        long before = chatTokens();
        for (int i = 1; i <= 2; i++) {
            var request = chat(UUID.randomUUID(), "token-fixture");
            var response = send("/api/guide/chat", "POST", request, cookie, null);
            assertEquals(200, response.statusCode(), response.body());
            var answer = json.readTree(response.body());
            assertEquals(2, answer.get("suggestions").size());
            assertEquals(20000 - 430 * i, answer.get("remaining").asInt());
            assertEquals(409, send("/api/guide/chat", "POST", request, cookie, null).statusCode());
            var usage = json.readTree(send("/api/guide/quota", "GET", null, cookie, null).body()).get("usage");
            assertEquals(i, usage.get("requests").asInt());
            assertEquals(304 * i, usage.get("inputTokens").asInt());
            assertEquals(126 * i, usage.get("outputTokens").asInt());
            assertEquals(before + 430 * i, chatTokens());
        }
        assertEquals(2, ((List<?>)operations.conversation(member.id, 1).get("items")).size());
        assertTrue(((List<?>)operations.sessions(1).get("items")).stream().anyMatch(item ->
                item instanceof cn.neocraft.operations.OperationsStore.Conversation c &&
                        c.key().equals(member.id) && c.turns()==2));
    }

    private long chatTokens() {
        var daily = (List<?>) operations.stats(7).get("tokenDaily");
        return daily.stream().map(value -> (Map<?, ?>) value).filter(row -> "chat".equals(row.get("purpose")))
                .mapToLong(row -> (long) row.get("inputTokens") + (long) row.get("outputTokens")).sum();
    }

    @Test
    void guestQuotaIsSeparateWithoutConsentPrompt() throws Exception {
        assertEquals(200,send("/api/posts/feed","GET",null,null,null).statusCode());
        assertEquals(200,send("/api/posts/about","GET",null,null,null).statusCode());
        assertEquals(401,send("/api/posts/mine","GET",null,null,null).statusCode());
        assertEquals(401,send("/api/guide/conversations","GET",null,null,null).statusCode());
        assertEquals(401,send("/api/posts","POST",Map.of(),null,null).statusCode());
        var visitor = send("/api/visitor","GET",null,null,null);
        String cookie = visitor.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        String path = "/api/guide/chat";
        var message = chat(UUID.randomUUID(),"你好");
        var cloud = new java.util.HashMap<>(message);
        cloud.put("conversationId",UUID.randomUUID());
        assertEquals(400,send(path,"POST",cloud,cookie,null).statusCode());
        var member = register();
        var reply = send(path,"POST",message,cookie,null);
        assertEquals(200,reply.statusCode(),reply.body());
        assertEquals(19900,json.readTree(reply.body()).get("remaining").asInt());
        assertEquals(409,send(path,"POST",message,cookie,null).statusCode());
        try {
            db.sql("UPDATE guide_settings SET guest_daily_tokens=100 WHERE id=1").update();
            assertEquals(429,send(path,"POST",chat(UUID.randomUUID(),"你好"),cookie,null).statusCode());
            var balance = send("/api/guide/quota","GET",null,member.cookie+"; "+cookie,null);
            assertEquals(20000,json.readTree(balance.body()).get("remaining").asInt());
        } finally {
            db.sql("UPDATE guide_settings SET guest_daily_tokens=20000 WHERE id=1").update();
        }
    }

    @Test
    void invalidAgentActionsAreRejectedAndCanBeRetried() throws Exception {
        String cookie = register().cookie();
        UUID id = UUID.randomUUID();
        var invalid = send("/api/guide/chat", "POST", chat(id, "bad-action"), cookie, null);
        assertEquals(502, invalid.statusCode(), invalid.body());
        var retry = send("/api/guide/chat", "POST", chat(id, "你好"), cookie, null);
        assertEquals(200, retry.statusCode(), retry.body());
        assertEquals(19900, json.readTree(retry.body()).get("remaining").asInt());
        var replay = send("/api/guide/chat", "POST", chat(id, "你好"), cookie, null);
        assertEquals(409, replay.statusCode(), replay.body());
    }

    @Test
    void cancellingRequestStopsInFlightAgent() throws Exception {
        String cookie = register().cookie();
        var id = UUID.randomUUID();
        var pending = http.sendAsync(request("/api/guide/chat", "POST", chat(id, "slow-test"), cookie, null),
                HttpResponse.BodyHandlers.ofString());
        assertTrue(AGENT_RUNNING.await(3, TimeUnit.SECONDS));
        assertEquals(204, send("/api/guide/chat/" + id, "DELETE", null, cookie, null).statusCode());
        assertTrue(AGENT_CANCELLED.await(2, TimeUnit.SECONDS));
        assertEquals(403, pending.get(3, TimeUnit.SECONDS).statusCode());
    }

    @Test
    void accountWithoutAgreementProfileAndReset() throws Exception {
        String name = "user" + UUID.randomUUID().toString().substring(0, 10);
        var data = new java.util.HashMap<String,Object>(Map.of("username",name,"password","password1","confirmPassword","password1"));
        String signup = "/api/account/register";
        assertEquals(200, send("/api/healthz", "GET", null, null, null).statusCode());
        assertEquals(200, send("/api/healthz/guide", "GET", null, null, null).statusCode());
        assertEquals(401, send("/api/posts", "GET", null, null, null).statusCode());
        assertEquals(200, send("/api/posts/discover", "GET", null, null, null).statusCode());
        assertEquals(200, send("/api/game/levels", "GET", null, null, null).statusCode());
        for(String route:List.of("/api/posts/mine", "/api/game/bootstrap", "/api/account/profile",
                "/api/guide/conversations", "/api/guide/runs", "/api/messages/unread"))
            assertEquals(401, send(route, "GET", null, null, null).statusCode(), route);
        assertEquals(401,send("/api/posts","POST",Map.of(),null,null).statusCode());
        data.put("confirmPassword", "wrong");
        assertEquals(400, send(signup,"POST",data,null,null).statusCode());
        data.put("confirmPassword", "password1");
        var response = send(signup,"POST",data,null,null);
        assertEquals(200, response.statusCode(), response.body());
        String uid = json.readTree(response.body()).get("user").get("id").asString();
        String cookie = response.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        String profile = "/api/account/profile";
        assertEquals(0,db.sql("SELECT COUNT(*) FROM visitor_preference WHERE member_id=?").param(uid).query(Integer.class).single());
        var fields = new java.util.HashMap<String,Object>(Map.of("publicLikes",true,"publicBookmarks",false,
                "country","中国","region","浙江","birthday","2000-02-29"));
        assertEquals(200, send(profile,"PUT",fields,cookie,null).statusCode());
        assertTrue(send(profile,"GET",null,cookie,null).body().contains("2000-02-29"));
        fields.put("birthday","2001-02-29");
        assertEquals(400, send(profile,"PUT",fields,cookie,null).statusCode());
        fields.remove("birthday");
        fields.put("region","随便");
        assertEquals(400, send(profile,"PUT",fields,cookie,null).statusCode());
        var admin = register();
        db.sql("UPDATE member_account SET group_id=3 WHERE id=?").param(admin.id).update();
        try {
            String path = "members/"+uid+"/password";
            adminPut(admin,path,Map.of("password","password2","confirmPassword","wrong"),400);
            adminPut(admin,path,Map.of("password","password2","confirmPassword","password2"),200);
            assertEquals(401,send(profile,"GET",null,cookie,null).statusCode());
            assertEquals(401,send("/api/account/login","POST",data,null,null).statusCode());
            data.put("password","password2");
            assertEquals(200,send("/api/account/login","POST",data,null,null).statusCode());
        } finally {
            db.sql("UPDATE member_account SET group_id=1 WHERE id=?").param(admin.id).update();
        }
    }

    @Test
    void discoverSkipsPrivatePostWithoutLosingCursorOrAuthorsCopy() throws Exception {
        var user = register();
        var ids = List.of(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        String keyword = "cursor" + UUID.randomUUID().toString().substring(0, 8);
        for (var id : ids) {
            var reply = send("/api/posts", "POST", Map.of("requestId", id, "title", keyword,
                    "markdown", "分页测试正文"), user.cookie, null);
            assertEquals(200, reply.statusCode(), reply.body());
        }
        assertEquals(200, send("/api/posts/" + ids.get(1) + "/visibility", "PUT",
                Map.of("privatePost", true), user.cookie, null).statusCode());
        String url = "/api/posts/discover?limit=1&q=" + keyword;
        var first = json.readTree(send(url, "GET", null, user.cookie, null).body());
        assertEquals(ids.getLast().toString(), first.get("items").get(0).get("id").asString());
        var second = json.readTree(send(url + "&before=" + first.get("nextCursor").asString(),
                "GET", null, user.cookie, null).body());
        assertEquals(ids.getFirst().toString(), second.get("items").get(0).get("id").asString());
        assertTrue(second.get("nextCursor").isNull());
        var mine = json.readTree(send("/api/posts/mine", "GET", null, user.cookie, null).body());
        assertEquals(3, mine.get("items").size());
        assertEquals(ids.get(1).toString(), mine.get("items").get(1).get("id").asString());
        String id = ids.getFirst().toString();
        db.sql("UPDATE post_text_card SET result_json=?, due_at=NULL WHERE content_id=?")
                .params(json.writeValueAsString(Map.of("text", "社区摘要", "highlights", List.of())), id).update();
        assertEquals("社区摘要", posts.published(id, null).card().text());
    }

    @Test
    void publicContextChecksRevisionFocusAndAuthorPrivacyBeforeCharging() throws Exception {
        var user = register();
        String cookie = user.cookie;
        var question = new java.util.HashMap<>(chat(UUID.randomUUID(), "讲讲这篇"));
        String path = "/api/guide/chat";
        String guest = send("/api/visitor","GET",null,null,null).headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        assertEquals(200, send(path, "POST", question, guest, null).statusCode());
        assertEquals(0,db.sql("SELECT COUNT(*) FROM guide_turn WHERE request_id=?")
                .param(question.get("id").toString()).query(Integer.class).single());
        for(String key:List.of("conversationId","explorationId","runId")){
            var forged = new java.util.HashMap<>(question);
            forged.put(key,UUID.randomUUID());
            assertEquals(400,send(path,"POST",forged,guest,null).statusCode());
        }
        var post = send("/api/posts", "POST", Map.of("requestId", UUID.randomUUID(),
                "title", "陪读测试", "markdown", "试试拉坯，写下体验。"), user.cookie, null);
        assertEquals(200, post.statusCode(), post.body());
        var data = json.readTree(post.body());
        String id = data.get("id").asString();
        question.put("postId", id);
        question.put("revision", -1);
        assertEquals(409, send(path, "POST", question, cookie, null).statusCode());
        question.put("revision", data.get("revision").asInt());
        question.put("focus", "伪造的原文");
        assertEquals(400, send(path, "POST", question, cookie, null).statusCode());
        question.put("focus", "拉坯");
        assertEquals(200, send(path, "POST", question, cookie, null).statusCode());
        assertEquals(200, send("/api/posts/" + id + "/visibility", "PUT", Map.of("privatePost", true), user.cookie, null).statusCode());
        question.put("id", UUID.randomUUID());
        assertEquals(404, send(path, "POST", question, cookie, null).statusCode());
        assertEquals(19900, json.readTree(send("/api/guide/quota", "GET", null, cookie, null).body()).get("remaining").asInt());
    }

    @Test
    void groupLimitChangesKeepAccountUsage() throws Exception {
        var user = register();
        var admin = register();
        String cookie = user.cookie;
        String name = "token-" + UUID.randomUUID().toString().substring(0,10);
        db.sql("INSERT INTO member_group(name) VALUES (?)").param(name).update();
        long group = db.sql("SELECT id FROM member_group WHERE name=?").param(name).query(Long.class).single();
        db.sql("UPDATE member_account SET group_id=3 WHERE id=?").param(admin.id).update();
        try {
            var settings = json.valueToTree(policy(group,true,false,false)).deepCopy();
            var rule = (tools.jackson.databind.node.ObjectNode) settings;
            rule.put("dailyTokens", -1);
            adminPut(admin,"groups/"+group,Map.of("policy",rule,"targets",List.of()),400);
            rule.put("dailyTokens",100);
            adminPut(admin,"groups/"+group,Map.of("policy",rule,"targets",List.of()),200);
            adminPut(admin,"members/"+user.id,Map.of("groupId",group),200);
            assertEquals(200,send("/api/guide/chat","POST",chat(UUID.randomUUID(),"你好"),cookie,null).statusCode());
            var exhausted = send("/api/guide/chat","POST",chat(UUID.randomUUID(),"你好"),cookie,null);
            assertEquals(429,exhausted.statusCode());
            assertTrue(exhausted.headers().firstValue("Retry-After").isPresent());
            adminPut(admin,"members/"+user.id,Map.of("groupId",1),200);
            assertEquals(19900,json.readTree(send("/api/guide/quota","GET",null,cookie,null).body()).get("remaining").asInt());
        } finally {
            db.sql("UPDATE member_account SET group_id=1 WHERE id IN (?,?)").params(user.id,admin.id).update();
            db.sql("DELETE FROM member_group WHERE id=?").param(group).update();
        }
    }

    @Test
    void adminPermissionsRequireSessionAndCsrf() throws Exception {
        String url = "/admin/api/content/post/about/publish";
        Map<String, String> version = Map.of("revision", "seed-v1");
        assertEquals(401, send(url, "POST", version, null, null).statusCode());
        assertEquals(401, send(url, "POST", version, null, "editor:editor-demo").statusCode());
        var admin = register();
        db.sql("UPDATE member_account SET group_id=3 WHERE id=?").param(admin.id).update();
        try {
            assertEquals(403, send(url, "POST", version, admin.cookie, null).statusCode());
            assertEquals(200, send("/admin/api/content/post/about/preview", "GET", null, admin.cookie, null).statusCode());
        } finally {
            db.sql("UPDATE member_account SET group_id=1 WHERE id=?").param(admin.id).update();
        }
        assertEquals(401, send("/admin/api/content/post/about/preview", "GET", null, null, null).statusCode());
    }

    @Test
    void moderationFollowsCurrentGroupsAndRestorationRespectsAuthorPrivacy() throws Exception {
        var admin = register();
        var editor = register();
        var author = register();
        String session = "/admin/api/session";
        String legacy = "editor:editor-demo";
        assertEquals(401, send(session, "GET", null, admin.cookie, null).statusCode());
        db.sql("UPDATE member_account SET group_id = 3 WHERE id = ?").param(admin.id).update();
        try {
            var cutoff = send(session, "GET", null, null, legacy);
            assertEquals(401, cutoff.statusCode());
            assertTrue(cutoff.headers().firstValue("WWW-Authenticate").isEmpty());
            assertEquals(200, send("/admin/api/groups", "GET", null, admin.cookie, legacy).statusCode());
            adminPut(admin, "members/" + admin.id, Map.of("groupId", 1), 409);
            adminPut(admin, "members/" + editor.id, Map.of("groupId", 2), 200);
            adminPut(editor, "members/"+author.id+"/password", Map.of("password","password1","confirmPassword","password1"),403);
            assertEquals(403, send("/admin/api/groups", "GET", null, editor.cookie, null).statusCode());
            assertEquals(403, send("/admin/api/content", "GET", null, editor.cookie, null).statusCode());
            var post = send("/api/posts", "POST", Map.of("requestId", UUID.randomUUID(), "title", "测试下架",
                    "markdown", "测试正文 #话题"), author.cookie, null);
            assertEquals(200, post.statusCode(), post.body());
            String id = json.readTree(post.body()).get("id").asString();
            String publicUrl = "/api/posts/" + id;
            String action = "moderation/" + id;
            String detail = "/admin/api/" + action;
            assertEquals(200, send(detail, "GET", null, editor.cookie, null).statusCode());
            adminPut(editor, action, Map.of("hidden", true), 200);
            assertEquals(404, send(publicUrl, "GET", null, admin.cookie, null).statusCode());
            adminPut(admin, "members/" + author.id, Map.of("groupId", 2), 200);
            assertEquals(404, send(detail, "GET", null, editor.cookie, null).statusCode());
            adminPut(editor, action, Map.of("hidden", false), 404);
            adminPut(admin, "members/" + author.id, Map.of("groupId", 1), 200);
            assertEquals(200, send(publicUrl + "/visibility", "PUT", Map.of("privatePost", true), author.cookie, null).statusCode());
            var history = send("/admin/api/moderation?hidden=true", "GET", null, editor.cookie, null);
            var unified = send("/admin/api/posts?status=unlisted&q=" + id, "GET", null, editor.cookie, null);
            assertEquals(200, unified.statusCode());
            var record = json.readTree(unified.body()).get("items").get(0);
            assertEquals(id, record.get("slug").asString());
            for (var field : List.of("title", "username", "nickname", "tags", "province", "kind", "official"))
                assertTrue(record.get(field) == null || record.get(field).isNull(), field);
            assertTrue(history.body().contains(id));
            assertFalse(history.body().contains("测试下架"));
            assertFalse(history.body().contains("测试正文"));
            assertEquals(404, send(detail, "GET", null, editor.cookie, null).statusCode());
            adminPut(editor, action, Map.of("hidden", false), 200);
            assertEquals(404, send(publicUrl, "GET", null, admin.cookie, null).statusCode());
            assertEquals(404, send(detail, "GET", null, editor.cookie, null).statusCode());
            adminPut(admin, "members/" + editor.id, Map.of("groupId", 1), 200);
            assertEquals(401, send(session, "GET", null, editor.cookie, null).statusCode());
        } finally {
            db.sql("UPDATE member_account SET group_id = 1 WHERE id IN (?, ?, ?)").params(admin.id, editor.id, author.id).update();
        }
    }

    @Test
    void loginScopesAndLastManagerAreIndependentOfGroupIdentity() throws Exception {
        var admin = register();
        db.sql("UPDATE member_account SET group_id=3 WHERE id=?").param(admin.id).update();
        String secret = UUID.randomUUID().toString();
        var credentials = Map.of("username", "login" + UUID.randomUUID().toString().substring(0,12),
                "password", secret, "confirmPassword", secret);
        var registration = send("/api/account/register", "POST", credentials, null, null);
        var uid = json.readTree(registration.body()).get("user").get("id").asString();
        assertTrue(uid.matches("[1-9][0-9]*"));
        String groupName = "scope-" + UUID.randomUUID().toString().substring(0,12);
        db.sql("INSERT INTO member_group(name) VALUES(?)").param(groupName).update();
        long group = db.sql("SELECT id FROM member_group WHERE name=?").param(groupName).query(Long.class).single();
        try {
            adminPut(admin, "members/" + uid, Map.of("groupId",group), 200);
            adminPut(admin, "groups/3", Map.of("policy", policy(3,true,true,false), "targets", List.of()), 409);
            for (boolean front : List.of(true,false)) {
                for (boolean back : List.of(true,false)) {
                    adminPut(admin, "groups/" + group, Map.of("policy", policy(group,front,back,true), "targets", List.of()), 200);
                    assertEquals(front ? 200 : 403, send("/api/account/login","POST",credentials,null,null).statusCode());
                    var login = send("/api/account/admin-login","POST",credentials,null,null);
                    assertEquals(back ? 200 : 403, login.statusCode());
                    if (back) {
                        String cookie = login.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
                        assertEquals(200, send("/admin/api/groups","GET",null,cookie,null).statusCode());
                        assertEquals(front ? 200 : 401, send("/api/messages/unread","GET",null,cookie,null).statusCode());
                    }
                }
            }
        } finally {
            db.sql("UPDATE member_account SET group_id=1 WHERE id IN (?,?)").params(uid,admin.id).update();
            db.sql("DELETE FROM member_group WHERE id=?").param(group).update();
        }
    }

    private cn.neocraft.community.GroupPolicy policy(long group,boolean front,boolean back,boolean manage) {
        int revision = db.sql("SELECT revision FROM member_group WHERE id=?").param(group).query(Integer.class).single();
        return new cn.neocraft.community.GroupPolicy(group,"test",revision,front,true,true,true,back,
                false,false,false,false,manage,false,false,false,false,20000);
    }

    private record Account(String id, String cookie) {}

    private Account register() throws Exception {
        String secret = UUID.randomUUID().toString();
        var response = send("/api/account/register", "POST", Map.of("username", "member" + UUID.randomUUID().toString().substring(0, 12),
                "password", secret, "confirmPassword", secret), null, null);
        assertEquals(200, response.statusCode(), response.body());
        return new Account(json.readTree(response.body()).get("user").get("id").asString(),
                response.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0]);
    }

    private void adminPut(Account actor, String path, Object data, int expected) throws Exception {
        var csrf = send("/admin/api/csrf", "GET", null, actor.cookie, null);
        assertEquals(200, csrf.statusCode(), csrf.body());
        String cookie = actor.cookie + "; " + csrf.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        var token = json.readTree(csrf.body());
        var mutation = HttpRequest.newBuilder(request("/admin/api/" + path, "PUT", data, cookie, null), (k,v) -> true)
                .header(token.get("headerName").asString(), token.get("token").asString()).build();
        var response = http.send(mutation, HttpResponse.BodyHandlers.ofString());
        assertEquals(expected, response.statusCode(), response.body());
    }

    private Document document(String slug, String title) {
        var metadata = new Metadata("post/" + slug, "post", slug, title, title, List.of("事务验证"), List.of(),
                List.of(), List.of(), null, null, List.of(), null, List.of(), List.of(), null, null, null, List.of(), null);
        return new Document(metadata, List.of(new Section("overview", "概述", "事务测试正文")));
    }

    private Map<String, Object> chat(UUID id, String text) {
        return Map.of("id", id, "session", UUID.randomUUID(), "messages", List.of(Map.of("role", "user", "content", text)));
    }

    private HttpResponse<String> send(String path, String method, Object data, String cookie, String credentials) throws Exception {
        return http.send(request(path, method, data, cookie, credentials), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest request(String path, String method, Object data, String cookie, String credentials) {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).timeout(Duration.ofSeconds(8))
                .header("Origin", "http://localhost:5280").header("X-Guide-Client-IP", address);
        if (cookie != null) request.header("Cookie", cookie);
        if (credentials != null) request.header("Authorization", "Basic "
                + Base64.getEncoder().encodeToString(credentials.getBytes(StandardCharsets.UTF_8)));
        return data == null ? request.method(method, HttpRequest.BodyPublishers.noBody()).build()
                : request.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(data))).build();
    }

    private static void answer(HttpExchange exchange, int status, String text) throws IOException {
        try (exchange) {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, status == 204 ? -1 : bytes.length);
            if (status != 204) exchange.getResponseBody().write(bytes);
        }
    }
}

