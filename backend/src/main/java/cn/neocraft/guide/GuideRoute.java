package cn.neocraft.guide;

import static cn.neocraft.guide.GuideContract.*;

/** The classifier and the final reply share one token reservation. */
record GuideRoute(boolean planning, int remaining, Usage classification) {
    static GuideRoute selected(Result result, int budget) {
        Usage usage = result.usage();
        if (!"selection".equals(result.outcome()) || result.planTrip() == null || usage == null
                || usage.inputTokens() < 0 || usage.outputTokens() < 0) {
            throw new GuideRegistry.InvalidReply();
        }
        if (usage.total() >= budget) throw new AgentClient.BudgetExceeded();
        return new GuideRoute(result.planTrip(), budget - (int) usage.total(), usage);
    }

    Usage totalUsage(Usage reply) {
        if (reply != null && reply.total() > remaining) throw new AgentClient.BudgetExceeded();
        if (classification == null) return reply;
        if (reply == null) return classification;
        return new Usage(classification.inputTokens() + reply.inputTokens(),
                         classification.outputTokens() + reply.outputTokens());
    }
}
