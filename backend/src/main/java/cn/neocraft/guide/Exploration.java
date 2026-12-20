package cn.neocraft.guide;

import cn.neocraft.community.PostData.Post;
import cn.neocraft.community.Posts;
import cn.neocraft.guide.GuideSearch.Ref;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.util.*;
import java.time.Duration;
import java.util.regex.Pattern;
import static cn.neocraft.guide.GuideContract.*;
import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;

/** One short-lived exploration spans several strictly isolated article conversations. */
@Service
class Exploration {
    private final GuideSearch search;
    private final GuideMemory memory;
    private final StringRedisTemplate redis;
    private final ObjectMapper json;
    private final Posts posts;
    private final boolean travel;
    private static final Duration TTL=Duration.ofHours(2);
    private static final Pattern ORDINAL=Pattern.compile("第([一二三四五六123456])(?:篇|个|条|站)");
    private static final String STALE="这篇贴文已经变化了，咱们重新找一找吧。";

    Exploration(GuideSearch search, GuideMemory memory, StringRedisTemplate redis, ObjectMapper json, Posts posts,
                @Value("${GUIDE_TRAVEL_ENABLED:true}") boolean travel) {
        this.search=search;
        this.memory=memory;
        this.redis=redis;
        this.json=json;
        this.posts=posts;
        this.travel=travel;
    }

    record Visit(UUID explorationId,String postId,int revision,boolean engaged) {}
    record Source(String id,int revision,String title) {}
    static class State {
        public List<Ref> read=new ArrayList<>(), batch=new ArrayList<>(), route=new ArrayList<>();
        public List<String> excluded=new ArrayList<>(), topics=new ArrayList<>(), engaged=new ArrayList<>();
        public int station=-1, pending=-1, focus=-1;
        public UUID lastMove;
        public String query="",prompt="",batchId="",routeQuery="";
        public long epoch;
        public boolean paused;
    }
    private String key(String uid,UUID id) {return "guide:explore:"+uid+":"+id;}
    private State load(String key) {
        String raw=redis.opsForValue().get(key);
        return raw==null?new State():json.readValue(raw,State.class);
    }
    private void save(String key, State s) {
        redis.opsForValue().set(key,json.writeValueAsString(s),TTL);
    }

    private static void recent(List<String> list,String value,int max) {
        list.remove(value);
        list.addFirst(value);
        if(list.size()>max) list.removeLast();
    }
    private static void seen(State s, Ref ref) {
        if(s.read.isEmpty() || !s.read.getFirst().id().equals(ref.id())) {
            s.read.addFirst(ref);
            if(s.read.size()>12) s.read.removeLast();
        } else s.read.set(0,ref);
        if(s.pending>=0 && s.route.get(s.pending).id().equals(ref.id())) {
            s.station=s.pending;
            s.pending=-1;
        }
    }

    void visit(String uid, Visit v) {
        if(v.explorationId==null || v.postId==null || !v.postId.matches("[a-z0-9-]{1,96}")) throw bad("贴文参数无效");
        var post=posts.published(v.postId,null);
        if(post.revision()!=v.revision) throw conflict(STALE);
        String key=key(uid,v.explorationId);
        synchronized (guard(key)) {
            State s=load(key);
            seen(s,Ref.of(post));
            if(v.engaged) {
                var c=memory.consent(uid,false);
                if(s.epoch!=c.epoch()) resetSignals(s,c.epoch());
                if(!s.engaged.contains(post.id())) {
                    var topics=GuideMemory.readingTopics(post.title()+" "+String.join(" ",post.tags()));
                    var repeated=topics.stream().filter(s.topics::contains).toList();
                    if(c.enabled() && !repeated.isEmpty()) memory.observe(uid,c.epoch(),repeated);
                    for(var topic:topics.reversed()) recent(s.topics,topic,12);
                    recent(s.engaged,post.id(),24);
                }
            }
            save(key,s);
        }
    }
    private final Object[] guards=java.util.stream.IntStream.range(0,64).mapToObj(i->new Object()).toArray();
    private Object guard(String key) {return guards[key.hashCode()&63];}
    private static void resetSignals(State s,long epoch) {
        s.epoch=epoch;
        s.topics.clear();
        s.engaged.clear();
    }

    record Plan(List<Ref> refs, Context context, Map<String,Object> direct) {
        static Plan ordinary() {return new Plan(List.of(),null,null);}
    }

    Reading enrich(Request request,Reading base,String question) {
        if (base==null || base.excerpt().length()<3500 || !base.focus().isEmpty()) return base;
        var p=posts.published(request.postId(),null);
        if (p.revision()!=request.revision()) throw conflict(STALE);
        String extra=search.supplement(p,question,base.excerpt());
        return extra.isBlank()?base:new Reading(base.title(),base.excerpt()+"\n\n"+extra,base.focus());
    }

    private List<Post> resolve(List<Ref> refs) {
        return refs.stream().map(r->{
            var p=search.read(r);
            if(p==null) throw conflict(STALE);
            return p;
        }).toList();
    }

    private static List<Source> sources(List<Post> docs) {
        return docs.stream().map(p->new Source(p.id(),p.revision(),p.title())).toList();
    }

    private Plan ask(List<Ref> refs,String purpose) {
        var docs=resolve(refs);
        var evidence=new ArrayList<Evidence>();
        for(int i=0;i<refs.size();i++) {
            var p=docs.get(i);
            var text = GuidePassages.evidence(p, refs.get(i).position());
            evidence.add(new Evidence(Redaction.clean(p.title()),text,place(p)));
        }
        return new Plan(refs,new Context(purpose,evidence),null);
    }

    Plan references(List<String> ids,String question,List<String> skipped) {
        var refs=new ArrayList<Ref>();
        var evidence=new ArrayList<Evidence>();
        var terms=new HashSet<String>();
        for(int i=1;i<question.length();i++)terms.add(question.substring(i-1,i+1));
        for(var id:ids) {
            try {
                var post=posts.published(id,null);
                var chunks=GuidePassages.chunks(post);
                var best=chunks.stream().max(Comparator.comparingLong(
                    chunk->terms.stream().filter(chunk::contains).count())).orElseThrow();
                refs.add(Ref.of(post));
                evidence.add(new Evidence(Redaction.clean(post.title()),Redaction.clean(best),place(post)));
            } catch(org.springframework.web.server.ResponseStatusException e) {
                if(e.getStatusCode().value()!=404 && e.getStatusCode().value()!=403)throw e;
                skipped.add(id);
            }
        }
        return refs.isEmpty()?Plan.ordinary():new Plan(refs,new Context("references",evidence),null);
    }

    void verify(Plan plan) {
        if(!plan.refs.isEmpty()) resolve(plan.refs);
    }

    void complete(Plan plan, Map<String,Object> body) {
        if(plan.context==null) return;
        var docs=resolve(plan.refs);
        body.put("sources",sources(docs));
    }

    // Keep recommendations usable even when the chat provider returns no text.
    private Plan recommend(String key, State s) {
        var docs=resolve(s.batch);
        var messages=new ArrayList<String>();
        for(int i=0;i<docs.size();i++) {
            Post p=docs.get(i);
            String title="《"+p.title()+"》";
            String lead=switch(i) {
                case 0 -> "我想先带你看看"+title+"。";
                case 1 -> "还有这篇"+title+"。";
                default -> title+"也值得翻翻。";
            };
            String summary=Redaction.clean(Objects.toString(p.summary(),"")).strip().split("[。！？\\n]")[0];
            if(!summary.isBlank() && !summary.equals(p.title()) && !summary.contains("http"))
                lead+=summary.codePointCount(0,summary.length())<=75?summary+"。":summary.substring(0,summary.offsetByCodePoints(0,68))+"…";
            messages.add(lead);
        }
        s.focus=-1;
        var result=reply(key,s,String.join("\n\n",messages),"打开第一篇","换一批","在地球上标出来");
        var links=sources(docs);
        result.direct.put("sources",links);
        result.direct.put("results",links);
        return result;
    }

    private static String place(Post p) {
        return p.location()==null?"":Objects.toString(p.location().name(),"");
    }

    private Plan reply(String key,State s,String text,String... suggestions) {
        save(key,s);
        return new Plan(List.of(),null,new LinkedHashMap<>(Map.of("text",text,
                "suggestions",List.of(suggestions),"local",true)));
    }
    private Plan open(String key,State s,Ref ref,boolean trip) {
        var p=resolve(List.of(ref)).getFirst();
        String msg="走，看看《"+p.title()+"》。";
        var suggestions=new ArrayList<String>();
        if(trip) {
            String lead=GuidePassages.excerpt(p,ref.position()).replaceAll("(?m)^#+.*|[*_\\[\\]]","").strip().split("[。！？\\n]")[0];
            String intro=lead.isBlank() || lead.length()>85 ? p.summary() : lead;
            msg=(place(p).isBlank()?"这站咱们读读":"一起去"+place(p)+"看看")+"《"+p.title()+"》。";
            if(!intro.isBlank() && intro.length()<=110) msg+="\n\n"+intro.replaceAll("[。！]+$","")+"。";
            suggestions.add("讲讲这篇");
            if(s.pending+1<s.route.size()) {
                var next=search.read(s.route.get(s.pending+1));
                if(next!=null) msg+="\n\n看完这篇，咱们再去看看《"+next.title()+"》？";
                suggestions.add("走吧");
            } else msg+="\n\n这就是咱们的最后一站啦。";
            suggestions.add("结束旅行");
        }
        var result=reply(key,s,msg,suggestions.toArray(String[]::new));
        result.direct.put("action",new Action("post",p.id(),p.title()));
        result.direct.put("sources",sources(List.of(p)));
        return result;
    }

    static int ordinal(String q) {
        var m=ORDINAL.matcher(q);
        return m.find()?"一二三四五六123456".indexOf(m.group(1))%6:-1;
    }

    Plan memoryCommand(String uid, Request request,String question) {
        if(request.explorationId()==null) return Plan.ordinary();
        String key=key(uid,request.explorationId());
        synchronized(guard(key)) {
            State s=load(key);
            if(request.id().equals(s.lastMove)) throw conflict("这次移动已经处理过了。");
            if(request.postId()!=null && request.revision()!=null) seen(s,new Ref(request.postId(),request.revision(),0));
            String q=question.replaceAll("[\\s？！!?。~～]+$","").strip();
            String prompt=s.prompt;
            s.prompt="";
            var consent=memory.consent(uid,false);
            if(s.epoch!=consent.epoch()) resetSignals(s,consent.epoch());
            if (prompt.equals("同意开启长期记忆") && q.matches("同意|我同意|确认开启|开启吧|同意开启")) q=prompt;
            if (prompt.equals("确认清空长期记忆") && q.matches("确认清空|确定清空")) q=prompt;
            var cmd=memory.command(uid,q,question,s.topics.stream().limit(2).toList(),q.equals(prompt));
            if(cmd!=null) {
                if(cmd.clear()) resetSignals(s,memory.consent(uid,false).epoch());
                if(!cmd.suggestions().isEmpty()) s.prompt=cmd.suggestions().getFirst();
                return reply(key,s,cmd.text(),cmd.suggestions().toArray(String[]::new));
            }
            if(!prompt.isEmpty() && q.matches("暂时不用|算了|取消")) return reply(key,s,"好呀，咱们接着聊。");
            for(String t:GuideMemory.likes(question)) recent(s.topics,t,12);
            save(key,s);
            return Plan.ordinary();
        }
    }

    Plan prepare(String uid, Request request,String question) {
        if(request.explorationId()==null) return Plan.ordinary();
        String key=key(uid,request.explorationId());
        synchronized(guard(key)) {
            State s=load(key);
            if(request.id().equals(s.lastMove)) throw conflict("这次移动已经处理过了。");
            String q=question.replaceAll("[\\s？！!?。~～]+$","").strip();
            if (q.matches(".*(先别动|不要打开|别打开|不要移动|先不要走|别跳转|不想去|不要带我|别带我).*")) {
                s.paused=!s.route.isEmpty();
                return reply(key,s,"好呀，咱们就留在这儿。");
            }
            if(q.matches("(结束|退出|停止|取消)(这次)?(旅行|行程|路线)|不逛了")) {
                s.route.clear();s.station=s.pending=-1;s.paused=false;
                return reply(key,s,"好呀，就逛到这儿。");
            }
            if(!s.route.isEmpty() && q.matches("先停一下|暂停(旅行)?|先不去|先不走|等一下|等等")) {
                s.paused=true;
                return reply(key,s,"好，咱们先在这儿待会儿。","继续旅行");
            }
            if(travel && q.matches("(走吧|出发吧?|好呀走吧|去下一站|下一站吧?|继续旅行|继续逛|跳过(这站)?|换个地方|走吧[，,](去|看看|带我去|咱们去).*)")) {
                if(s.route.isEmpty()) return reply(key,s,"想去哪儿逛逛？","带我逛逛茶文化");
                if(s.paused && q.equals("走吧")) return reply(key,s,"想接着刚才的路线走吗？","继续旅行");
                int next=s.station+1;
                if(q.startsWith("跳过") && (s.pending>=0 || s.station<0)) next++;
                if(next>=s.route.size()) return reply(key,s,"咱们已经逛完这条路线啦。","结束旅行");
                var ref=s.route.get(next);
                if(search.read(ref)==null) {
                    s.route.remove(next);
                    s.pending=-1;
                    return reply(key,s,"这站的贴文现在看不到了，要跳过它吗？","下一站","结束旅行");
                }
                s.pending=next;s.paused=false;s.lastMove=request.id();
                return open(key,s,ref,true);
            }

            boolean compare=q.matches(".*(比较|对比|区别|有啥不同|有什么不同|有何不同|跟.*比|和.*比|哪[个篇种].*更|哪个更|异同).*");
            if(compare && (q.matches(".*(两|俩|上[一篇]|刚才|之前|这几|哪个更|哪篇更|前一篇|第一篇|推荐).*") || q.matches("(对比|比较)一下|哪[个篇种].*更.*"))) {
                var refs=q.contains("推荐") || q.contains("第一篇") || s.read.size()<2 && !q.contains("上") ? s.batch : s.read;
                if(refs.size()<2) return reply(key,s,"我还没弄清你想比哪两篇。先一起看看另一篇？");
                return ask(List.copyOf(refs.subList(0,2)),"compare");
            }
            int pos=ordinal(q);
            if(pos>=s.batch.size() && pos>=0) return reply(key,s,"这次没有那么多篇，要再找找吗？");
            if(pos>=0) s.focus=pos;
            if(pos>=0 && q.matches(".*(不要|先别|不用).*")) return reply(key,s,"好，先放一放。");
            if(q.matches("清除标记|取消标记|清空标记|取消高亮")) {
                var r=reply(key,s,"好，标记收起来了。");
                r.direct.put("highlight",List.of());
                return r;
            }
            if(q.matches(".*(标出来|标一下|标出第|标到地图|地图上看看|地球上看|高亮|标在地图).*") && !q.matches(".*(不要|不用|别).*")) {
                List<Ref> chosen=s.focus>=0 && !q.matches(".*(全部|都|这些).*")?List.of(s.batch.get(s.focus)):s.batch;
                if(chosen.isEmpty() && !s.read.isEmpty()) chosen=List.of(s.read.getFirst());
                var docs=resolve(chosen);
                var points=docs.stream().filter(p->p.location()!=null).map(Post::id).toList();
                if(points.isEmpty()) return reply(key,s,"我没找到可以标在地球上的地点。");
                var r=reply(key,s,points.size()<docs.size()?"有些贴文没写地点，能找到的我都标出来了。":"看，就在这儿。","清除标记");
                r.direct.put("highlight",points);
                return r;
            }
            if(q.matches("(打开|带我去看|看看|去看|读读)(刚才说的|刚才的|推荐的|那|这|第[一二三123])?(个|篇|条)?(吧|呀)?") && !s.batch.isEmpty()) {
                int i=s.focus>=0?s.focus:s.batch.size()==1?0:-1;
                if(i<0) return reply(key,s,"你想先看哪篇？","打开第一篇","打开第二篇");
                return open(key,s,s.batch.get(i),false);
            }
            if (q.matches(".*(上一篇|前一篇).*") && s.read.size()<2)
                return reply(key,s,"我这边还没有上一篇的记录。你还记得它讲的是什么吗？");
            if(q.matches("(打开|看看|带我去看)(上一篇|前一篇)(吧)?")) return open(key,s,s.read.get(1),false);
            if(pos>=0) {
                save(key,s);
                var ref=s.batch.get(pos);
                if(q.matches(".*(在哪|哪里|地点).*")) {
                    var p=resolve(List.of(ref)).getFirst();
                    return reply(key,s,place(p).isBlank()?"这篇没写具体地点。":"在"+place(p)+"。","打开吧","标出来");
                }
                return ask(List.of(ref),"detail");
            }
            if(q.matches(".*(上一篇|刚才那篇).*") && s.read.size()>1) return ask(List.of(s.read.get(1)),"detail");

            boolean trip=travel && q.matches(".*(带我逛|带我游|带我去逛|带我看一圈|来一趟|主题旅行|规划.*路线|带我看看.*文化|.*之旅|换条路线).*");
            boolean more=q.matches("换一批|再来几篇|还有别的吗|换几篇");
            boolean refine=q.matches("更偏.*|再简单.*|简单点|更简单.*|只看.*|短一点|换个方向.*") && !s.query.isBlank();
            if(q.matches(".*(不想看|不需要推荐|不要推荐|不用推荐|不想去|不要带我|别带我|先别推荐).*"))
                return reply(key,s,"好，那咱们先不看这些。");
            if(!trip && !more && !refine && !q.matches(".*(找一找|找找|帮我找|找篇|找点|找出|介绍几|搜搜|搜一下|看点|适合睡前|想读|有没有.*(手工|手作|适合|好玩)|能自己动手|适合周末|找点|找些|找几|找一|搜一搜|搜索|推荐|想看|有没有.*(帖子|贴子|帖文|贴文|文章|手艺|相关|适合|体验)|周末.*(动手|手艺)|来几篇|类似的|相关贴文).*"))
                return Plan.ordinary();
            var preferences=memory.preferences(uid);
            var interests=new ArrayList<>(s.topics);
            var avoid=new ArrayList<String>();
            for(var p:preferences) {
                if(p.strength()<0) avoid.add(p.topic());
                else if(!interests.contains(p.topic())) interests.add(p.topic());
            }
            boolean alternate=trip && q.equals("换条路线");
            String query=alternate?s.routeQuery:more?s.query:refine?s.query+" "+q:q;
            if(query.isBlank()) query="推荐几篇";
            Set<String> excluded=more?new LinkedHashSet<>(s.excluded):new LinkedHashSet<>();
            if(q.matches(".*(类似|和这篇相关|跟这篇相关|相似|像刚才|相关贴文).*") && !s.read.isEmpty()) {
                var p=search.read(s.read.getFirst());
                if(p!=null) {query=p.title();excluded.add(p.id());}
            }
            if(!trip && request.postId()!=null) excluded.add(request.postId());
            if(alternate) s.route.forEach(r->excluded.add(r.id()));
            var refs=trip?search.route(query,excluded,interests,avoid):search.find(query,excluded,interests,avoid,3);
            if(refs.isEmpty()) return reply(key,s,more?"这一批我暂时找不到新的了。换个方向试试？":"我没找到特别合适的。有没有哪种手艺是你想试的？");
            if(trip) {
                s.routeQuery=query;
                s.route=new ArrayList<>(refs);
                s.station=s.pending=-1;
                s.paused=false;
                var docs=resolve(refs);
                String first=docs.getFirst().title();
                String last=docs.getLast().title();
                return reply(key,s,"先去看看《"+first+"》怎么样？"+(docs.size()>1?"\n\n我还想带你去看看《"+last+"》。":""),
                        "走吧","换条路线","结束旅行");
            }
            s.batch=new ArrayList<>(refs);
            s.batchId=UUID.randomUUID().toString();
            s.query=query.substring(0,Math.min(query.length(),240));
            excluded.addAll(refs.stream().map(Ref::id).toList());
            s.excluded=new ArrayList<>(excluded.stream().limit(60).toList());
            return recommend(key,s);
        }
    }
}
