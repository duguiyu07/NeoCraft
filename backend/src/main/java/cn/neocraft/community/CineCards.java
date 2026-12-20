package cn.neocraft.community;

import java.io.IOException;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.conflict;

@Service
class CineCards {
    record Craft(String name, String english, String region, String explanation,
                 double longitude, double latitude, List<String> sources) {}
    record Credit(String name, String role, String englishRole, String caption, boolean picture) {}
    record Card(String title, String reason, long edition, List<Craft> crafts, List<Credit> credits) {}

    private final JdbcClient db;
    private final Map<String,Craft> samples = new HashMap<>();

    CineCards(JdbcClient db, ObjectMapper json) throws IOException {
        this.db = db;
        var data = json.readTree(new ClassPathResource("cine-v1.json").getContentAsByteArray());
        for (var sample : data.required("samples")) {
            String name = sample.required("name").asString();
            String region = sample.required("region").asString();
            List<String> urls = new ArrayList<>();
            for (var source : sample.required("sources")) urls.add(source.required("url").asString());
            // Representative craft regions only. Never geocode an author or use their address.
            Craft craft = switch (sample.required("id").asString()) {
                case "nantong" -> new Craft(name,"Nantong blue calico",region,
                    "A cut-paper stencil guides the paste that preserves white motifs on a blue ground.",120.89,31.98,urls);
                case "katazome" -> new Craft(name,"Japanese katazome",region,
                    "Rice paste applied through a stencil keeps selected areas of the cloth free of dye.",138,36,urls);
                case "dabu" -> new Craft(name,"Bagru dabu",region,
                    "A clay-rich paste protects the base colour of the patterned cloth during dyeing.",75.54,26.81,urls);
                case "danzhai" -> new Craft(name,"Danzhai Miao batik",region,
                    "Wax lines resist the indigo bath. Hot water removes the wax to reveal the design.",107.79,26.2,urls);
                case "batik" -> new Craft(name,"Indonesian batik",region,
                    "Wax is drawn in dots and lines. Waxing and dyeing can be repeated for several colours.",113,-2,urls);
                case "zhoucheng" -> new Craft(name,"Zhoucheng Bai tie-dye",region,
                    "Gathered fabric is stitched tightly before dyeing. Removing the thread reveals pale motifs.",100.1,25.87,urls);
                case "bandhani" -> new Craft(name,"Gujarati bandhani",region,
                    "Thread binds small areas of cloth to keep the dye from reaching them.",71.5,22.5,urls);
                default -> null;
            };
            if (craft != null) samples.put(name,craft);
        }
    }

    private static String englishRole(String role) {
        return switch (role) {
            case "设计版面，标出两道工序的对应位置" -> "Layout design";
            case "拍摄或挑选获准使用的工序照片" -> "Photography and image selection";
            case "绘制技法示意图，标出留白的位置" -> "Illustration";
            case "核对术语，整理双语图注" -> "Translation and terminology";
            case "撰写工艺说明，区分共同点与差异" -> "Writing";
            case "记录试作步骤，整理材料清单" -> "Process documentation";
            case "查找工艺资料并标注来源" -> "Research and attribution";
            default -> "Editing and review";
        };
    }

    private Credit credit(String project,String owner,String role) {
        return db.sql("""
            SELECT COALESCE(p.nickname,m.username),c.caption,c.picture IS NOT NULL
            FROM cine_contributions c JOIN member_account m ON m.id=c.owner_id
            LEFT JOIN member_profile p ON p.member_id=m.id
            WHERE c.project_id=? AND c.owner_id=? AND c.submitted
            """).params(project,owner).query((rs,i) -> new Credit(rs.getString(1),role,englishRole(role),
                    rs.getString(2),rs.getBoolean(3))).optional().orElseThrow(() -> conflict("素材未提交"));
    }

    Card create(CineProposals.View view,long edition) {
        var plan = view.plan();
        var crafts = Arrays.stream(plan.topic().split(" × ")).map(samples::get).toList();
        if (crafts.stream().anyMatch(Objects::isNull)) throw conflict("找不到对应的双语样本");
        return new Card(plan.topic(),plan.reason(),edition,crafts,List.of(
            credit(view.projectId(),view.first(),plan.firstRole()),
            credit(view.projectId(),view.second(),plan.secondRole())));
    }
}
