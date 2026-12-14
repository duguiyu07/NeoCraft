package cn.neocraft.content;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

import static cn.neocraft.content.ContentData.*;

@Mapper
public interface CatalogMapper {
    @Select("""
        SELECT p.code AS id, p.name, p.full_name, p.longitude, p.latitude, p.intro, COUNT(cp.id) AS count
        FROM province p LEFT JOIN content_index c ON c.province_code = p.code
        LEFT JOIN community_post cp ON cp.id=c.slug AND cp.private_at IS NULL AND cp.deleted_at IS NULL AND cp.withdrawn_at IS NULL AND cp.hidden_at IS NULL
        GROUP BY p.code, p.name, p.full_name, p.longitude, p.latitude, p.intro ORDER BY p.code
        """)
    List<ProvinceRow> provinces();

    @Select("""
        <script>
        SELECT IFNULL(c.projection, JSON_OBJECT(
            'type','post','slug',cp.id,'title',cp.title,'summary',cp.summary,'tags',cp.tags_json,
            'aliases',JSON_ARRAY(),'revision',CAST(cp.revision AS CHAR),'cover',cp.images_json->>'$[0].src',
            'country',cp.location_json->>'$.region.country','city',cp.location_json->>'$.region.city',
            'coordinates',IF(cp.location_json IS NULL, JSON_ARRAY(),
                JSON_ARRAY(cp.location_json->'$.longitude',cp.location_json->'$.latitude'))))
        FROM community_post cp LEFT JOIN content_index c ON cp.id=c.slug
        LEFT JOIN province p ON p.code = c.province_code
        WHERE cp.private_at IS NULL AND cp.deleted_at IS NULL AND cp.withdrawn_at IS NULL AND cp.hidden_at IS NULL
            <if test="province != null">AND c.province_code = #{province}</if>
            <if test="tag != null">AND JSON_CONTAINS(cp.tags_json, JSON_QUOTE(#{tag}))</if>
            <if test="q != null">AND LOCATE(LOWER(#{q}), LOWER(CONCAT_WS(' ', cp.title, cp.summary, c.keywords, p.full_name, p.name))) > 0</if>
        ORDER BY cp.seq
        </script>
        """)
    List<String> published(@Param("type") String type, @Param("province") String province,
                           @Param("tag") String tag, @Param("q") String query);

    @Select("""
        SELECT r.filename, r.sha256 FROM content_item i JOIN content_revision r
            ON r.type = i.type AND r.slug = i.slug AND r.revision = i.published_revision
        JOIN community_post cp ON cp.id=i.slug AND cp.private_at IS NULL AND cp.deleted_at IS NULL AND cp.withdrawn_at IS NULL AND cp.hidden_at IS NULL
        WHERE i.type = #{type} AND i.slug = #{slug}
        """)
    VersionFile current(@Param("type") String type, @Param("slug") String slug);

    @Select("SELECT EXISTS(SELECT 1 FROM published_media i JOIN community_post cp ON cp.id=i.slug AND cp.private_at IS NULL AND cp.deleted_at IS NULL AND cp.withdrawn_at IS NULL AND cp.hidden_at IS NULL WHERE path = #{asset})")
    boolean publishedMedia(String asset);

    @Select("""
        <script>
        SELECT type, slug, draft_revision, published_revision, draft_title, draft_province, tags, status
        FROM (
            SELECT i.type, i.slug, i.draft_revision, i.published_revision, i.draft_title, i.draft_province,
                i.draft_tags AS tags, i.seq,
                CASE WHEN i.published_revision = i.draft_revision THEN 'published'
                    WHEN i.published_revision IS NOT NULL THEN 'updated'
                    WHEN EXISTS (SELECT 1 FROM content_audit a WHERE a.type = i.type AND a.slug = i.slug
                        AND a.operation = 'unpublish') THEN 'unlisted' ELSE 'draft' END AS status
            FROM content_item i
        ) folder
        <where>
            <if test="type != null">type = #{type}</if>
            <if test="province != null">AND draft_province = #{province}</if>
            <if test="tag != null">AND JSON_CONTAINS(tags, JSON_QUOTE(#{tag}))</if>
            <if test="q != null">AND LOCATE(LOWER(#{q}), LOWER(draft_title)) > 0</if>
            <if test="state != null">AND status = #{state}</if>
        </where>
        ORDER BY seq DESC
        </script>
        """)
    List<Item> admin(@Param("type") String type, @Param("province") String province,
                     @Param("tag") String tag, @Param("q") String query, @Param("state") String state);
}

