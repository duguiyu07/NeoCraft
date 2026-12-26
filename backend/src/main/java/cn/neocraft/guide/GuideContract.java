package cn.neocraft.guide;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class GuideContract {
    private GuideContract() {}

    public record Message(String role, String content) {}
    public record Request(UUID id, UUID session, List<Message> messages, String postId, Integer revision, String focus, UUID explorationId,
                          List<String> references, String skill, UUID runId, UUID conversationId, Long runVersion, Map<String,String> options,
                          Trip guestTrip) {
        public Request(UUID id, UUID session, List<Message> messages, String postId, Integer revision, String focus,
                       UUID explorationId, List<String> references, String skill, UUID runId, UUID conversationId,
                       Long runVersion, Map<String,String> options) {
            this(id,session,messages,postId,revision,focus,explorationId,references,skill,runId,conversationId,runVersion,options,null);
        }
        public Request(UUID id, UUID session, List<Message> messages, String postId, Integer revision, String focus, UUID explorationId) {
            this(id,session,messages,postId,revision,focus,explorationId,null,null,null,null,null,null);
        }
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

    public record AgentRequest(UUID requestId, UUID traceId, long deadlineAt, String expectedProviderId, List<Message> messages, List<Target> catalog, Reading reading, int budget, Context context, TripInput trip,
                               boolean classifyTrip) {
        public AgentRequest(UUID requestId, UUID traceId, long deadlineAt, String expectedProviderId,
                            List<Message> messages, List<Target> catalog, Reading reading, int budget, Context context, TripInput trip) {
            this(requestId,traceId,deadlineAt,expectedProviderId,messages,catalog,reading,budget,context,trip,false);
        }
    }
    public record TripInput(Map<String,String> params, Trip previous) {}
    public record TripItem(int day,String start,String end,String title,Integer cost,Integer source,
                           String detail,List<Double> point) {
        public TripItem(int day,String start,String end,String title,Integer cost,Integer source){
            this(day,start,end,title,cost,source,null,null);
        }
    }
    public record TripWeather(int day,String text,int source) {}
    public record TripLink(String title,String url,long at) {}
    public record Trip(String status,String summary,java.util.Map<String,String> params,List<TripItem> items,
                       List<TripLink> links,Double longitude,Double latitude,List<TripWeather> weather,List<String> notices) {
        public Trip {
            weather = weather == null ? List.of() : List.copyOf(weather);
            notices = notices == null ? List.of() : List.copyOf(notices);
        }
        public Trip(String status,String summary,java.util.Map<String,String> params,List<TripItem> items,
                    List<TripLink> links,Double longitude,Double latitude){
            this(status,summary,params,items,links,longitude,latitude,List.of(),List.of());
        }
    }
    public record Usage(int inputTokens, int outputTokens) {
        public long total() { return (long) inputTokens + outputTokens; }
    }
    public record Result(String text, String outcome, Action action, List<Action> choices, Usage usage, List<String> suggestions, Trip trip,
                         Boolean planTrip) {
        public Result(String text,String outcome,Action action,List<Action> choices,Usage usage,List<String> suggestions,Trip trip) {
            this(text,outcome,action,choices,usage,suggestions,trip,null);
        }
        public Result(String text,String outcome,Action action,List<Action> choices,Usage usage,List<String> suggestions) {
            this(text,outcome,action,choices,usage,suggestions,null);
        }
    }
    public record Status(boolean ready, String providerId, String provider) {}
    public record Access(boolean enabled, int status, String notice) {}
}

