package cn.neocraft.community;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static cn.neocraft.api.ApiErrors.bad;

public record ProfileOptions(List<String> genders, List<String> countries, Map<String, List<String>> regions,
                             String today) {
    private static final List<String> GENDERS = List.of("男", "女", "其他", "不公开");
    private static final List<String> COUNTRIES = Arrays.stream(Locale.getISOCountries())
            .map(code -> new Locale.Builder().setRegion(code).build().getDisplayCountry(Locale.SIMPLIFIED_CHINESE))
            .distinct().sorted(java.text.Collator.getInstance(Locale.CHINA)).toList();
    private static final Map<String, List<String>> REGIONS = Map.of(
            "中国", List.of("北京 上海 天津 重庆 河北 山西 辽宁 吉林 黑龙江 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 海南 四川 贵州 云南 陕西 甘肃 青海 内蒙古 广西 西藏 宁夏 新疆 香港 澳门 台湾".split(" ")),
            "新加坡", List.of("中区", "东区", "东北区", "北区", "西区"),
            "日本", List.of("北海道", "东北", "关东", "中部", "近畿", "中国地方", "四国", "九州及冲绳"),
            "美国", List.of("东北部", "中西部", "南部", "西部"),
            "英国", List.of("英格兰", "苏格兰", "威尔士", "北爱尔兰"),
            "加拿大", List.of("安大略", "魁北克", "不列颠哥伦比亚", "阿尔伯塔", "曼尼托巴", "萨斯喀彻温", "新斯科舍", "新不伦瑞克", "纽芬兰与拉布拉多", "爱德华王子岛", "育空", "西北地区", "努纳武特"),
            "澳大利亚", List.of("新南威尔士", "维多利亚", "昆士兰", "西澳大利亚", "南澳大利亚", "塔斯马尼亚", "首都领地", "北领地"));

    static ProfileOptions current() {
        return new ProfileOptions(GENDERS, COUNTRIES, REGIONS, LocalDate.now(ZoneId.of("Asia/Shanghai")).toString());
    }

    static void validate(Profiles.Settings input) {
        if (input.gender() != null && !GENDERS.contains(input.gender())) throw bad("请选择有效的性别");
        if (input.country() != null && !COUNTRIES.contains(input.country())) throw bad("请选择有效的国家或地区");
        if (input.region() != null && (input.country() == null ||
                !REGIONS.getOrDefault(input.country(), List.of()).contains(input.region()))) throw bad("请选择对应的地区");
        if (input.birthday() != null) {
            try {
                var date = LocalDate.parse(input.birthday());
                if (date.getYear() < 1900 || date.isAfter(LocalDate.parse(current().today()))) throw bad("生日超出范围");
            } catch (java.time.format.DateTimeParseException error) { throw bad("生日格式无效"); }
        }
    }
}
