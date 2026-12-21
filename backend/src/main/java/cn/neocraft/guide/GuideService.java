package cn.neocraft.guide;

import cn.neocraft.community.Posts;
import cn.neocraft.operations.OperationsStore;
import cn.neocraft.visitor.NetworkProfile.Client;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.visitor.PrivacyStore.Visitor;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.guide.GuideContract.*;

@Service
public class GuideService {
    private static final Logger LOG = LoggerFactory.getLogger(GuideService.class);
    private static final String UNAVAILABLE = "Neo暂时无法回复，请稍后重试。";
    private final Map<CallKey, Call> calls = new ConcurrentHashMap<>();
    private final Clock clock;
    private final PrivacyStore privacy;
    private final GuideRegistry registry;
    private final OperationsStore operations;
    private final AgentClient agent;
    private final GuideGate gate;
    private final RedisQuota quota;
    private final Posts posts;
    private final Exploration exploration;
    private final GuideRuns runs;
    private final GuideHistory history;
    private final MeterRegistry metrics;
    private final Semaphore slots;
    private final long timeout;

    public GuideService(GuideHistory history, Clock clock, PrivacyStore privacy, GuideRegistry registry, OperationsStore operations, AgentClient agent,
                        GuideGate gate, Posts posts, Exploration exploration, GuideRuns runs, RedisQuota quota, MeterRegistry metrics, @Value("${site.max-parallel}") int parallel,
                        @Value("${site.timeout-ms}") long timeout) {
        if (parallel < 1 || timeout < 100 || timeout > 30_000) throw new IllegalArgumentException("Invalid guide capacity");
        this.history=history;
        this.clock = clock;
        this.privacy = privacy;
        this.registry = registry;
        this.operations = operations;
        this.agent = agent;
        this.gate = gate;
        this.posts = posts;
        this.exploration = exploration;
        this.runs = runs;
        this.quota = quota;
        this.metrics = metrics;
        this.slots = new Semaphore(parallel);
        this.timeout = timeout;
        metrics.gauge("guide.inflight", calls, Map::size);
    }

    ResponseEntity<Map<String, Object>> reply(String uid, int limit, Request request, Visitor visitor, Client client) {
        List<Message> messages = checkedMessages(request);
        Status status = agent.status();
        Access access = gate.access(status, client);
        if (!access.enabled()) return blocked(access, null);
        String policy = privacy.policy(status.providerId());
        gate.initialConsent(visitor, policy);
        UUID trace = UUID.randomUUID();
        long started = clock.millis();
        var reservation = quota.reservation(uid, limit, request.id(), trace, started);
        var key = new CallKey(visitor.id(), request.id());
        var call = new Call(trace, client.campus());
        if (calls.putIfAbsent(key, call) != null) return failure(409, "这条消息仍在处理中。", trace);

        boolean reserved = false;
        boolean slot = false;
        boolean completed = false;
        boolean pending = false;
        String outcome = "unavailable";
        Usage usage = null;
        GuideRuns.Attempt attempt=null;
        try {
            slot = slots.tryAcquire();
            if (!slot) return ResponseEntity.status(503).header("Retry-After", "1")
                    .body(Map.of("error", "Neo正在处理其他对话，请重试。"));
            var turn=history.begin(uid,request,messages);
            if (turn.replay() != null) {
                outcome = "replay";
                completed = true;
                return ResponseEntity.ok(turn.replay());
            }
            pending=request.conversationId()!=null;
            messages=turn.messages();
            Reading reading = reading(request);
            String question=messages.getLast().content();
            boolean mock="mock".equals(status.providerId());
            boolean planning=request.runId()!=null || "trip".equals(request.skill()) ||
                request.conversationId()==null && mock && GuideRuns.mockPlanning(request,question);
            if(mock&&!planning&&question.matches("(请|帮我|给我|想)*规划(一条|一下)?路线[。？！]?")){
                var reply=Map.<String,Object>of("text","想在站内阅读，还是计划实地出行？","local",true,
                    "suggestions",List.of("站内阅读路线","实地旅行"));
                history.finish(request,reply);
                completed=true;
                return ResponseEntity.ok(reply);
            }
            var skipped=new java.util.ArrayList<String>();
            String siteQuery=question.equals("站内阅读路线")?"带我逛逛":question;
            // Consent and memory commands stay local. Free-form discovery follows intent resolution.
            var plan=!turn.refs().isEmpty()?exploration.references(turn.refs(),question,skipped)
                :planning?Exploration.Plan.ordinary():exploration.memoryCommand(uid,request,siteQuery);
            if(!skipped.isEmpty() && request.references()!=null && !request.references().isEmpty())
                throw new ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                    "以下贴文已删除或不可见，请移除后重试："+String.join("、",skipped));
            if(mock && !planning && plan.direct()==null && turn.refs().isEmpty())
                plan=exploration.prepare(uid,request,siteQuery);
            if (plan.direct()!=null) {
                if (call.cancelled) return cancelled(client, trace);
                outcome = "local";
                history.finish(request,plan.direct());
                completed = true;
                return ResponseEntity.ok(plan.direct());
            }
            int budget = quota.reserve(reservation);
            if (budget == 0) throw new AgentClient.BudgetExceeded();
            if (budget < 0) {
                outcome = "duplicate";
                return failure(409, budget == -2 ? "这条消息已经处理过。" : "该账号有另一条消息正在处理中。", trace);
            }
            reserved = true;
            if (call.cancelled) return failure(403, "此对话已停止", trace);

            long deadline = started + timeout;
            Usage routing=null;
            if(!mock && !planning && turn.refs().isEmpty() && request.conversationId()==null) {
                var selection=call.ask(new AgentRequest(request.id(),trace,deadline,status.providerId(),
                    messages,List.of(),null,budget,null,null,true));
                routing=selection.usage();
                if(!"selection".equals(selection.outcome()) || selection.planTrip()==null || routing==null
                    || routing.inputTokens()<0 || routing.outputTokens()<0) throw new GuideRegistry.InvalidReply();
                if(routing.total()>=budget) throw new AgentClient.BudgetExceeded();
                budget-=(int)routing.total();
                planning=selection.planTrip();
            }
            if(!mock && !planning && turn.refs().isEmpty() && plan.context()==null)
                plan=exploration.prepare(uid,request,siteQuery);
            List<Target> catalog = !planning && plan.context()==null && plan.direct()==null ? registry.catalog() : List.of();
            if (planning) {
                reading = null;
            } else if (plan.context()!=null && !plan.context().purpose().equals("references")) {
                messages = List.of(messages.getLast());
                reading = null;
            }
            Reading enriched=exploration.enrich(request,reading,messages.getLast().content());
            if (clock.millis() >= deadline) throw new TimeoutException();
            if (planning) attempt = runs.start(uid, request);
            var run=attempt;
            var result=plan.direct()!=null
                ? new Result((String)plan.direct().get("text"),"conversation",null,List.of(),null,List.of())
                : registry.validate(call.ask(new AgentRequest(request.id(), trace, deadline, status.providerId(),
                    messages, catalog, enriched, budget,plan.context(),run==null?null:run.input())));
            if((run==null)!=(result.trip()==null))throw new GuideRegistry.InvalidReply();
            usage = result.usage();
            if (usage != null && usage.total() > budget) throw new AgentClient.BudgetExceeded();
            if(routing!=null) usage=new Usage(routing.inputTokens()+(usage==null?0:usage.inputTokens()),
                                              routing.outputTokens()+(usage==null?0:usage.outputTokens()));
            Result answer=new Result(result.text(),result.outcome(),result.action(),result.choices(),usage,
                                     result.suggestions(),result.trip());
            if (reading != null && !reading.equals(reading(request))) throw stalePost();
            exploration.verify(plan);
            // Freeze the user-visible reply before settlement. A retry must retain the same
            // navigation choices and sources even if a post changes after the transaction.
            var saved = replyContent(plan, answer, run, skipped);
            Access finalAccess = gate.finish(visitor, agent.status(), policy, client, request, answer, reservation, () -> call.cancelled,
                () -> {
                    if (run != null && GuestAccess.isGuest(uid)) {
                        saved.put("run", runs.saveTemporary(run, answer.trip()));
                        saved.put("temporaryTrip", answer.trip());
                    } else if (run != null) saved.put("run", runs.save(run, answer.trip()));
                    history.finish(request, saved);
                });
            if (!finalAccess.enabled()) {
                outcome = "cancelled";
                return finalAccess.notice().startsWith("此对话") ? failure(403, finalAccess.notice(), trace) : blocked(finalAccess, trace);
            }
            completed = true;
            outcome = answer.outcome();
            return success(saved, usage, reservation, trace);
        } catch (AgentClient.BudgetExceeded exhausted) {
            outcome = "quota";
            event(visitor, request, "quota_block", "daily", client);
            long reset = reservation.day().resetAt();
            String notice = GuestAccess.isGuest(uid)
                    ? (limit == 0 ? "访客 AI 额度暂未开放，请登录使用账号额度。" : "今日访客额度不足，北京时间零点恢复。登录后可使用账号独立额度。")
                    : (limit == 0 ? "当前用户组未开放模型额度。" : "今日 Token 不足，请缩短对话或等待北京时间零点重置。");
            return ResponseEntity.status(429).header("X-Trace-Id", trace.toString())
                    .header("Retry-After", Long.toString(Math.max(1, (reset - started + 999) / 1000)))
                    .body(Map.of("error", notice,
                            "limit", limit, "remaining", quota.remaining(reservation), "resetAt", reset));
        } catch (AgentClient.ProviderChanged error) {
            outcome = "provider_changed";
            return blocked(new Access(false, 403, "模型服务已更新，请检查 AI 授权。"), trace);
        } catch (CancellationException error) {
            outcome = "cancelled";
            return cancelled(client, trace);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            outcome = "cancelled";
            return failure(503, UNAVAILABLE, trace);
        } catch (TimeoutException | ExecutionException | IllegalStateException | GuideRegistry.InvalidReply error) {
            if (call.cancelled) {
                outcome = "cancelled";
                return cancelled(client, trace);
            }
            outcome = (error instanceof TimeoutException || error.getCause() instanceof HttpTimeoutException)
                    ? "timeout" : "error";
            event(visitor, request, "ai_error", "provider", client);
            return failure(502, UNAVAILABLE, trace);
        } catch (tools.jackson.core.JacksonException error) {
            outcome = "error";
            event(visitor, request, "ai_error", "provider", client);
            return failure(502, UNAVAILABLE, trace);
        } catch (ResponseStatusException error) {
            outcome = "conflict";
            return failure(error.getStatusCode().value(), error.getReason(), trace);
        } catch (DataAccessException | org.springframework.transaction.TransactionException error) {
            outcome = "storage_unavailable";
            return failure(503, UNAVAILABLE, trace);
        } finally {
            if (!completed) {
                if(pending)try{history.abort(request);}catch(DataAccessException ex){LOG.warn("History cleanup failed {}",trace);}
                call.cancel();
                if (reserved) release(reservation);
                if(attempt!=null)try{runs.fail(attempt,"cancelled".equals(outcome));}
                catch(DataAccessException error){LOG.warn("Could not finalize trip {}",trace);}
            }
            if (slot) slots.release();
            calls.remove(key, call);
            track(request.id(), trace, started, outcome, usage);
        }
    }

    private void attachSources(Exploration.Plan plan, Result answer, GuideRuns.Attempt run, Map<String,Object> target) {
        var trip=answer.trip();
        if(run!=null && trip!=null){
            if(trip.params()==null)throw new GuideRegistry.InvalidReply();
            if("cancelled".equals(trip.status()))return;
            if("waiting".equals(trip.status())){
                if(plan.context()==null)return;
                String text=answer.text();
                if(answer.suggestions().contains("生成旅行简报") && answer.suggestions().contains("继续调整"))return;
                String origin=trip.params().getOrDefault("origin",run.input().params().getOrDefault("origin",""));
                String city=trip.params().getOrDefault("city",run.input().params().getOrDefault("city",""));
                boolean citesPost=text.matches("(?s).*(参考|根据|文中|贴文|原文|文章).*");
                boolean recommends=text.matches("(?s).*(推荐|值得|建议去|建议到|可以去|适合).*");
                boolean grounded=plan.context().sources().stream().anyMatch(source->{
                    String place=source.place(), title=source.title();
                    if(title!=null && !title.isBlank() && text.contains(title)
                        && (text.contains("《"+title+"》") || !title.equals(origin)
                            && !title.equals(place) && !title.equals(city)))return true;
                    if(place==null || place.isBlank() || !text.contains(place))return false;
                    return citesPost || recommends && !origin.contains(place) && (origin.isBlank() || !place.contains(origin))
                        && !city.contains(place) && (city.isBlank() || !place.contains(city));
                });
                if(!grounded)return;
            }
        }
        exploration.complete(plan,target);
    }

    private Map<String, Object> replyContent(Exploration.Plan plan, Result answer, GuideRuns.Attempt run,
                                             List<String> skipped) {
        var body = new LinkedHashMap<String, Object>();
        if (plan.direct() != null) {
            body.putAll(plan.direct());
        } else {
            body.put("text", answer.text());
            body.put("outcome", answer.outcome());
            if (run != null) body.put("local", true);
            if (answer.action() != null) body.put("action", answer.action());
            if (!answer.choices().isEmpty()) body.put("choices", answer.choices());
            if (!answer.suggestions().isEmpty()) body.put("suggestions", answer.suggestions());
            attachSources(plan, answer, run, body);
        }
        if (!skipped.isEmpty()) body.put("skipped", skipped);
        return body;
    }

    private ResponseEntity<Map<String, Object>> success(Map<String, Object> saved, Usage usage,
                                                        RedisQuota.Reservation reservation, UUID trace) {
        var body = new LinkedHashMap<>(saved);
        body.put("limit", reservation.limit());
        try {
            body.put("remaining", quota.remaining(reservation));
        } catch (DataAccessException error) {
            body.put("remaining", null);
        }
        body.put("resetAt", reservation.day().resetAt());
        if (usage != null) body.put("usage", usage);
        return ResponseEntity.ok().header("X-Trace-Id", trace.toString()).body(body);
    }

    Map<String, Object> balance(String uid, int limit) {
        var r = quota.reservation(uid, limit, UUID.randomUUID(), UUID.randomUUID(), clock.millis());
        return Map.of("limit", limit, "remaining", quota.remaining(r), "resetAt", r.day().resetAt(),
                "usage", operations.accountUsage(r.day().date(), r.accountKey()));
    }

    private static ResponseStatusException stalePost() {
        return new ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT, "贴文已更新，请刷新后再提问。");
    }

    private Reading reading(Request request) {
        if (request.postId() == null) return null;
        if (!request.postId().matches("[a-z0-9-]{1,96}") || request.revision() == null) throw bad("贴文参数无效");
        // Deliberately use anonymous visibility, even for the author.
        var post = posts.published(request.postId(), null);
        if (post.revision() != request.revision()) throw stalePost();
        return ReadingWindow.build(post.title(), post.markdown(), request.focus(), request.messages().getLast().content());
    }

    private void release(RedisQuota.Reservation reservation) {
        try {
            quota.release(reservation);
        } catch (DataAccessException error) {
            LOG.warn("Quota release pending lease expiry trace={}", reservation.trace());
        }
    }

    void cancelRequest(Visitor visitor, UUID id) {
        if (visitor == null) return;
        Call call = calls.get(new CallKey(visitor.id(), id));
        if (call != null) call.cancel();
    }

    void cancelForMode(String mode) {
        calls.values().forEach(call -> { if (!GuideGate.access(mode, true, call.campus).enabled()) call.cancel(); });
    }

    private ResponseEntity<Map<String, Object>> cancelled(Client client, UUID trace) {
        Access access = gate.access(agent.status(), client);
        return access.enabled() ? failure(403, "此对话已停止", trace) : blocked(access, trace);
    }

    private void event(Visitor visitor, Request request, String kind, String label, Client client) {
        try {
            operations.event(visitor, request.id() + ":" + kind, kind, label, client);
        } catch (DataAccessException error) {
            LOG.warn("Guide analytics write unavailable request={}", request.id());
        }
    }

    private static ResponseEntity<Map<String, Object>> blocked(Access access, UUID trace) {
        var response = ResponseEntity.status(access.status());
        if (trace != null) response.header("X-Trace-Id", trace.toString());
        return response.body(Map.of("error", access.notice(), "agentUnavailable", true));
    }

    private static ResponseEntity<Map<String, Object>> failure(int status, String message, UUID trace) {
        return ResponseEntity.status(status).header("X-Trace-Id", trace.toString()).body(Map.of("error", message));
    }

    private void track(UUID id, UUID trace, long started, String outcome, Usage usage) {
        long elapsed = Math.max(0, clock.millis() - started);
        metrics.timer("guide.duration", "outcome", outcome).record(elapsed, TimeUnit.MILLISECONDS);
        if (usage != null) {
            metrics.counter("guide.tokens", "direction", "input").increment(usage.inputTokens());
            metrics.counter("guide.tokens", "direction", "output").increment(usage.outputTokens());
        }
        LOG.info("guide request={} trace={} duration_ms={} outcome={} input_tokens={} output_tokens={}", id, trace, elapsed,
                outcome, usage == null ? 0 : usage.inputTokens(), usage == null ? 0 : usage.outputTokens());
    }

    static List<Message> checkedMessages(Request request) {
        if (request == null || request.id() == null || request.session() == null || request.messages() == null
                || request.messages().isEmpty() || request.messages().size() > 13) throw bad("对话内容无效");
        String lastRole = null;
        for (Message message : request.messages()) {
            if (message == null || !("user".equals(message.role()) || "assistant".equals(message.role()))
                    || message.content() == null || message.content().isBlank() || message.content().length() > 3500) {
                throw bad("对话内容无效");
            }
            lastRole = message.role();
        }
        if (!"user".equals(lastRole) || request.messages().getLast().content().strip().length() > 1000) throw bad("最后一条消息无效");
        return request.messages().stream().map(msg -> {
            int cap = msg == request.messages().getLast() ? 1000 : 3500;
            return new Message(msg.role(), Redaction.clean(msg.content().strip(), cap));
        }).toList();
    }

    private record CallKey(String visitor, UUID request) {}

    private final class Call {
        private final UUID trace;
        private final boolean campus;
        private volatile boolean cancelled;
        private CompletableFuture<?> future;

        private Call(UUID trace, boolean campus) {
            this.trace = trace;
            this.campus = campus;
        }

        private Result ask(AgentRequest request) throws InterruptedException, ExecutionException, TimeoutException {
            if(cancelled) throw new CancellationException();
            if(clock.millis()>=request.deadlineAt()) throw new TimeoutException();
            CompletableFuture<HttpResponse<String>> response=agent.reply(request);
            attach(response);
            return agent.result(response.get(Math.max(1,request.deadlineAt()-clock.millis()),TimeUnit.MILLISECONDS));
        }

        private synchronized void attach(CompletableFuture<?> future) {
            this.future = future;
            if (cancelled) {
                future.cancel(true);
                agent.cancel(trace);
            }
        }

        private synchronized void cancel() {
            if (cancelled) return;
            cancelled = true;
            if (future != null) {
                future.cancel(true);
                agent.cancel(trace);
            }
        }
    }
}

