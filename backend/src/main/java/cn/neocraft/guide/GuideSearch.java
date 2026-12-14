package cn.neocraft.guide;

import cn.neocraft.community.PostData.Post;
import cn.neocraft.community.Posts;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
class GuideSearch {
    private final GuideIndex index;
    private final Posts posts;

    private final JdbcClient db;
    GuideSearch(GuideIndex index, Posts posts, JdbcClient db) {
        this.db=db;
        this.index=index;
        this.posts=posts;
    }

    record Ref(String id,int revision,int position) {
        static Ref of(Post p) { return new Ref(p.id(),p.revision(),0); }
    }
    private record Entry(String id,int revision,String title,String text,boolean images) {
        String key(){return GuideIndex.key(id,revision);}
    }

    Post read(Ref ref) {
        try {
            var p=posts.published(ref.id,null);
            return p.revision()==ref.revision?p:null;
        } catch (ResponseStatusException e) {
            if (e.getStatusCode().value()!=404) throw e;
            return null;
        }
    }

    static String excerpt(Post post,int position) {
        var parts=GuideIndex.chunks(post);
        return Redaction.clean(parts.get(Math.min(Math.max(position,0),parts.size()-1)));
    }

    static String theme(String input) {
        String q=input.replaceAll("^(现在就|我想|我只有.{1,6}[，,]|能不能|请|帮我|带我|给我|再|有没有|想|找找|搜索|推荐|找|来|看一看|看看|看|逛逛|逛一圈|逛|几篇|一篇|几个|几条|点|一些|些|关于|有关)+","")
                .replaceAll("(的|吧|吗|呀|呢|啊|帖子|贴子|贴文|帖文|文章|相关|内容|之旅|路线|旅行|[?？。！! ])+$","").strip();
        return q.substring(0,Math.min(q.length(),160));
    }

    String supplement(Post post,String question,String window) {
        String key=GuideIndex.key(post.id(),post.revision());
        return index.search(question).stream().filter(h->h.key().equals(key) && h.score()>=.4).findFirst()
            .map(hit->excerpt(post,hit.position())).filter(s->!window.contains(s)).orElse("");
    }

    List<Ref> route(String input,Set<String> exclude,List<String> interests,List<String> avoid) {
        int limit=input.matches(".*(五分钟|5分钟|简单|短一点).*")?3:4;
        if (!input.contains("茶") || input.contains("凉茶") || input.contains("茶具")) return find(input,exclude,interests,avoid,limit);
        // Follow a shared theme across making, using and sharing, never hard-code post IDs.
        List<Ref> stops=new ArrayList<>();
        for (String aspect:List.of("绿茶制作","青瓷茶具","茶文化交流")) {
            for (Ref ref:find(aspect,exclude,interests,avoid,8)) {
                var p=read(ref);
                if(p!=null && (p.title()+p.markdown()).contains("茶")
                        && (aspect.contains("茶具")?p.markdown().contains("茶具"):p.title().contains("茶"))) {
                    stops.add(ref);
                    exclude.add(ref.id());
                    break;
                }
            }
        }
        return stops;
    }

    List<Ref> find(String input, Set<String> exclude,List<String> interests,List<String> avoid,int limit) {
        String q=theme(input);
        boolean generic=q.isBlank() || q.matches("随便.*|有趣.*|适合我.*|(我|自己)(可能|会|可能会|比较)?(喜欢|感兴趣)|符合我(的)?(兴趣|喜好)|感兴趣|好看的?");
        if (generic) q=String.join(" ",interests.stream().limit(3).toList());
        final String query=q;
        var pairs=new HashSet<String>();
        for(int i=1;i<q.length();i++) pairs.add(q.substring(i-1,i+1));
        if (q.length()==1) pairs.add(q);
        var semantic=new HashMap<String,GuideIndex.Hit>();
        var scores=new HashMap<String,Double>();
        if (!q.isBlank()) {
            int rank=0;
            for (var hit:index.search(q)) {
                if (hit.score()<0.39 || rank>0 && hit.score()<0.43) break;
                semantic.put(hit.key(),hit);
                scores.put(hit.key(),1.0/(10+rank++));
            }
        }
        var terms=GuideMemory.topics(q);
        var rows=db.sql("SELECT p.id,p.revision,p.title,p.tags_json,LEFT(p.markdown,6000),JSON_LENGTH(p.images_json) "
                +"FROM community_post p WHERE "+GuideIndex.PUBLIC+" AND p.id NOT IN ('about','privacy') ORDER BY p.seq DESC")
                .query((r,i)->new Entry(r.getString(1),r.getInt(2),r.getString(3),
                        r.getString(3)+" "+r.getString(4)+" "+r.getString(5),r.getInt(6)>0)).list();
        var keywords=new LinkedHashMap<String,Integer>();
        for (var row:rows) {
            if (exclude.contains(row.id) || input.contains("有图")&&!row.images
                    || avoid.stream().anyMatch(t->(generic||!query.contains(t)) && GuideMemory.readingTopics(row.title).contains(t))) {
                scores.remove(row.key());
                continue;
            }
            int count=(int)pairs.stream().filter(row.text::contains).count();
            if (!q.isBlank() && row.title.contains(q)) count+=20;
            if (!q.isBlank() && row.text.contains(q)) count+=5;
            var categories=GuideMemory.readingTopics(row.title);
            if (terms.stream().anyMatch(categories::contains)) count+=8;
            if (!terms.isEmpty() && terms.stream().noneMatch(t->row.text.contains(t)||categories.contains(t))
                    && !generic && !q.contains("茶具")) {
                scores.remove(row.key());
                continue;
            }
            if (count>0 && (count>=Math.min(2,pairs.size()) || generic || terms.stream().anyMatch(row.text::contains)))
                keywords.put(row.key(),count);
            if (generic) scores.putIfAbsent(row.key(),0.001);
            if (scores.containsKey(row.key()) && interests.stream().anyMatch(row.title::contains))
                scores.merge(row.key(),0.008,Double::sum);
        }
        int rank=0;
        for (var k:keywords.entrySet().stream().sorted(Map.Entry.<String,Integer>comparingByValue().reversed()).toList()) {
            scores.merge(k.getKey(),(k.getValue()>=8 ? 1.6 : .5)/(10+rank++),Double::sum);
        }
        List<Ref> results=new ArrayList<>();
        for (var row:rows.stream().filter(r->scores.containsKey(r.key()) && !exclude.contains(r.id))
                .sorted(Comparator.comparingDouble((Entry r)->scores.get(r.key())).reversed()).toList()) {
            var hit=semantic.get(row.key());
            var ref=new Ref(row.id,row.revision,hit==null?0:hit.position());
            var post=read(ref);
            if (post==null) continue;
            if (hit==null && !query.isBlank()) {
                var parts=GuideIndex.chunks(post);
                int best=0;
                for(int i=0;i<parts.size();i++) {
                    int count=(int)pairs.stream().filter(parts.get(i)::contains).count();
                    if(count>best) {best=count;ref=new Ref(row.id,row.revision,i);}
                }
            }
            results.add(ref);
            if(results.size()==limit) break;
        }
        return results;
    }
}
