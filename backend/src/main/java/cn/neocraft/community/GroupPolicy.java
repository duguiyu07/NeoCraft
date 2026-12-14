package cn.neocraft.community;

import java.util.ArrayList;
import java.util.List;
import static cn.neocraft.security.SecurityConfig.*;

public record GroupPolicy(long id, String name, int revision, boolean canLogin, boolean canPost, boolean canComment,
                          boolean canBeFollowed, boolean canAdmin, boolean canModerate, boolean canEdit,
                          boolean canPublish, boolean canUsers, boolean canGroups, boolean canStats,
                          boolean canChats, boolean canAgent, boolean official, Integer dailyTokens) {
    public List<String> authorities() {
        List<String> roles = new ArrayList<>();
        if (!canAdmin) return roles;
        if (canModerate) roles.add(MODERATE);
        if (canEdit) roles.add(EDIT);
        if (canPublish) roles.add(PUBLISH);
        if (canUsers) roles.add(USERS);
        if (canGroups) roles.add(GROUPS);
        if (canStats) roles.add(STATS);
        if (canChats) roles.add(CHATS);
        if (canAgent) roles.add(MANAGE);
        return roles;
    }
}
