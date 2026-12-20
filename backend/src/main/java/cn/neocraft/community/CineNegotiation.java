package cn.neocraft.community;

import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.conflict;

@Service
class CineNegotiation {
    record Plan(String topic, String reason, String outcome, String firstRole, String secondRole,
                String language, String rhythm, int dailyMinutes, int days, String basis) {}

    // One agent per participant. Each sees only its owner's explicitly shared projection.
    record Agent(List<String> interests, List<String> languages, List<String> skills,
                 Integer minutes, String mode) {
        List<String> offers() {
            List<String> roles = new ArrayList<>();
            if (skills != null) for (String skill : skills) {
                String role = switch (skill) {
                    case "设计" -> "设计版面，标出两道工序的对应位置";
                    case "摄影" -> "拍摄或挑选获准使用的工序照片";
                    case "绘画" -> "绘制技法示意图，标出留白的位置";
                    case "翻译" -> "核对术语，整理双语图注";
                    case "写作" -> "撰写工艺说明，区分共同点与差异";
                    case "手工" -> "记录试作步骤，整理材料清单";
                    default -> null;
                };
                if (role != null) roles.add(role);
            }
            return roles;
        }

        boolean accepts(String choice) {
            return mode == null || mode.equals("either") || mode.equals(choice);
        }
    }

    private final CineMatches library;
    private final ObjectMapper json;

    CineNegotiation(CineMatches library, ObjectMapper json) {
        this.library = library;
        this.json = json;
    }

    Plan negotiate(Map<String,Object> first, Map<String,Object> second) {
        Agent a = json.convertValue(first,Agent.class);
        Agent b = json.convertValue(second,Agent.class);
        var topic = library.topic(a.interests,b.interests);
        if (topic == null) throw conflict("现有样本没有共同或关联主题，请先核对文化兴趣");
        String rhythm;
        if (a.accepts("async") && b.accepts("async")) rhythm = "分时完成";
        else if (a.accepts("sync") && b.accepts("sync")) rhythm = "同时在线，具体时段另约";
        else throw conflict("双方协作节奏冲突，请先商量时间并更新护照和授权");

        var left = a.offers();
        var right = b.offers();
        String initial = left.stream().findFirst().orElse("查找工艺资料并标注来源");
        String firstRole = initial;
        String secondRole = right.stream().filter(role -> !role.equals(initial))
                .findFirst().orElse("核对来源和说明，合并双方成果");
        // Counteroffer if the first choice duplicates the other agent's only skill.
        if (right.contains(firstRole) && right.size() == 1 && left.size() > 1) {
            secondRole = firstRole;
            firstRole = left.get(1);
        }
        String language = "建议图示配短句，交流语言待商定";
        if (a.languages != null && b.languages != null)
            language = a.languages.stream().filter(b.languages::contains).findFirst()
                    .orElse("未找到共同语言，建议各写母语图注并共同核对翻译");
        int daily = Math.min(30, Math.min(a.minutes == null ? 15 : a.minutes, b.minutes == null ? 15 : b.minutes));
        List<String> notes = new ArrayList<>();
        if (a.minutes == null || b.minutes == null) notes.add("未提供的时间按每天 15 分钟试排");
        if (a.mode == null || b.mode == null) notes.add("未提供的节奏暂按可协商处理");
        if (!left.contains(firstRole) || !right.contains(secondRole)) notes.add("技能不足或重复时补充资料整理与校对");
        notes.add("每人预计 60 分钟，每天最多安排 30 分钟");
        return new Plan(topic.first() + (topic.second() == null ? "" : " × " + topic.second()),
                topic.reason(),topic.idea(),firstRole,secondRole,language,rhythm,daily,
                (60 + daily - 1) / daily,String.join("。",notes) + "。");
    }
}
