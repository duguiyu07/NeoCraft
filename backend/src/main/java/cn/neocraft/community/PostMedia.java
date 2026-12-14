package cn.neocraft.community;

import cn.neocraft.content.ArticleText;
import cn.neocraft.content.ContentService;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.community.PostData.Picture;

@Service
public class PostMedia {
    private final JdbcClient db;
    private final ContentService content;

    public PostMedia(JdbcClient db, ContentService content) {
        this.db = db;
        this.content = content;
    }

    @Transactional(rollbackFor = IOException.class)
    public String upload(String member, MultipartFile file) throws IOException {
        String src = content.upload(file);
        db.sql("INSERT IGNORE INTO community_media_owner (member_id, path) VALUES (:member, :path)")
                .param("member", member).param("path", ArticleText.localAsset(src)).update();
        return src;
    }

    public boolean owned(String member, String path) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM community_media_owner WHERE member_id = :member AND path = :path)")
                .param("member", member).param("path", path).query(Boolean.class).single();
    }

    public boolean published(String path) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM community_post_media m JOIN community_post p ON p.id = m.post_id
                              WHERE m.path = :path AND p.withdrawn_at IS NULL
                                  AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.private_at IS NULL)
                    OR EXISTS(SELECT 1 FROM member_profile WHERE avatar_path = :path)
                """).param("path", path).query(Boolean.class).single();
    }

    List<Picture> validate(String member, List<Picture> images) {
        if (images == null) return List.of();
        if (images.size() > 12) throw bad("最多可以添加 12 张配图");
        for (Picture image : images) {
            if (image == null || image.alt() == null || image.alt().length() > 300
                    || image.alt().indexOf('\n') >= 0 || image.alt().indexOf('\r') >= 0) {
                throw bad("替代文本最多 300 字");
            }
            String path = ArticleText.localAsset(image.src());
            if (path != null && !owned(member, path)) throw bad("请选择已上传的配图");
        }
        return List.copyOf(images);
    }

    void replace(String id, List<Picture> images) {
        db.sql("DELETE FROM community_post_media WHERE post_id = :post").param("post", id).update();
        for (String path : images.stream().map(Picture::src).map(ArticleText::localAsset)
                .filter(Objects::nonNull).distinct().toList()) {
            db.sql("INSERT INTO community_post_media (post_id, path) VALUES (:post, :path)")
                    .param("post", id).param("path", path).update();
        }
    }
}
