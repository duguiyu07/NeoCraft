package cn.neocraft.guide;

import java.util.List;
import java.util.UUID;

public final class GuideContract {
    private GuideContract() {}

    public record Message(String role, String content) {}
    public record Request(UUID id, UUID session, List<Message> messages, String postId, Integer revision, String focus, UUID explorationId) {
        public Request(UUID id, UUID session, List<Message> messages, String postId, Integer revision, String focus) {
            this(id,session,messages,postId,revision,focus,null);
        }
    }
    public record Evidence(String title,String excerpt,String place) {}
    public record Context(String purpose,List<Evidence> sources) {}
    public record Reading(String title, String excerpt, String focus) {}
    public record Action(String kind, String id, String label) {}
    public record Target(String kind, String id, String label, List<String> aliases) {
        Action action() { return new Action(kind, id, label); }
    }

    public record AgentRequest(UUID requestId, UUID traceId, long deadlineAt, String expectedProviderId, List<Message> messages, List<Target> catalog, Reading reading, int budget, Context context) {}
    public record Usage(int inputTokens, int outputTokens) {
        public long total() { return (long) inputTokens + outputTokens; }
    }
    public record Result(String text, String outcome, Action action, List<Action> choices, Usage usage, List<String> suggestions) {}
    public record Status(boolean ready, String providerId, String provider) {}
    public record Access(boolean enabled, int status, String notice) {}
}

