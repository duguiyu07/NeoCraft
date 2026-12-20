package cn.neocraft.guide;

import java.util.regex.Pattern;

final class Redaction {
    private static final Rule[] RULES = {
            rule("(?iu)\\b(?:sk|rk|pk|ghp|xox[baprs])[-_][A-Za-z0-9_-]{12,}\\b", "[密钥]"),
            rule("(?iu)(\\b(?:api[_ -]?key|secret|token|password|authorization|bearer)\\s*[:=]?\\s+|(?:密钥|密码|令牌)\\s*[:：=]?\\s*)[A-Za-z0-9._~+/=-]{8,}", "$1[凭据]"),
            rule("[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}", "[邮箱]"),
            rule("(?<!\\d)(?:(?:\\+?86)[ -]?)?1[3-9]\\d(?:[ -]?\\d){8}(?!\\d)", "[手机号]"),
            rule("(?<!\\d)(?:\\d{17}[\\dXx]|\\d{15})(?!\\d)", "[证件号]"),
            rule("(学号\\s*[:：]?\\s*)[A-Za-z]?\\d{5,16}", "$1[学号]"),
            rule("(姓名\\s*[:：]\\s*|我叫\\s*)[\\p{IsHan}·]{2,8}(?=[，。！？、,\\s]|$)", "$1[姓名]"),
            rule("((?:详细地址|家庭地址|家庭住址|住址)\\s*[:：]\\s*)[^，。！？;\\n]{5,80}", "$1[地址]"),
            rule("(?<!\\d)(?:\\d{1,3}\\.){3}\\d{1,3}(?!\\d)", "[IP 地址]"),
            rule("(?i)(?<![\\da-f:])(?=[\\da-f:]*:[\\da-f:]*:)[\\da-f]{0,4}(?::[\\da-f]{0,4}){2,7}(?![\\da-f:])", "[IP 地址]")
    };

    private Redaction() {}

    static String clean(String value) {
        for (Rule rule : RULES) value = rule.pattern().matcher(value).replaceAll(rule.replacement());
        return value;
    }

    static String clean(String value, int limit) {
        String text = clean(value);
        if (text.length() <= limit) return text;
        return text.substring(0, Character.isHighSurrogate(text.charAt(limit - 1)) ? limit - 1 : limit);
    }

    private static Rule rule(String pattern, String replacement) {
        return new Rule(Pattern.compile(pattern), replacement);
    }

    private record Rule(Pattern pattern, String replacement) {}
}

