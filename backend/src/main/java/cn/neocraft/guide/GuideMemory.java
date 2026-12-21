package cn.neocraft.guide;

import java.time.Clock;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class GuideMemory {
    private final JdbcClient db;
    private final Clock clock;
    private final boolean available;
    private static final Pattern TOPICS = Pattern.compile(
        "汉绣|青瓷|陶瓷|制瓷|瓷器|陶艺|陶器|陶土|刺绣|苏绣|湘绣|蜀绣|茶文化|茶艺|绿茶|龙井|茶具|豫剧|京剧|昆曲|戏曲|木雕|雕刻|剪纸|风筝|手作|手工艺|皮影|编织|织锦|扎染|蜡染|美食|舞蹈|音乐|书法|绘画|戏剧|建筑|漆器|节气|民俗|服饰|传统技艺|非遗");
    private static final Pattern LIKE = Pattern.compile("(?:^|[，,。！])(?:(?:请帮我|请|帮我|请你)?记住[：:，, ]*)?(?:我|自己|我自己)?(?:真的|最近|特别|很|挺|更|好|超|一直)*(?:喜欢|爱看|迷上|偏爱|想多看|对[^，,。？！]{1,16}(?<!不)感兴趣)([^，,。？！]{0,32})");
    private static final Pattern REJECT = Pattern.compile(
        "(?:^|[，,。！]|但(?:是)?|不过)(?:其实)?(?:我|自己)?(?:现在|已经|并|真的|只是|是|更|也){0,3}(?:对.{1,12})?(?:不喜欢|没兴趣|不感兴趣|不是我喜欢|别再推荐|不爱看|只是帮|替朋友|给朋友|随便看看|猜错了)|^你猜错了");
    record Choice(boolean enabled, long epoch) {}
    record Preference(String topic, int strength, String evidence) {}
    record Reply(String text,List<String> suggestions,boolean clear) {
        Reply(String text) { this(text,List.of(),false); }
    }

    GuideMemory(JdbcClient db, Clock clock, @Value("${GUIDE_MEMORY_ENABLED:true}") boolean available) {
        this.db=db;
        this.clock=clock;
        this.available=available;
    }

    static List<String> topics(String text) {
        return TOPICS.matcher(text).results().map(m->m.group()).distinct().limit(5).toList();
    }

    static List<String> readingTopics(String title) {
        var found=new LinkedHashSet<>(topics(title));
        if (title.matches(".*(汉绣|湘绣|苏绣|蜀绣|粤绣|刺绣).*")) found.add("刺绣");
        if (title.matches(".*(制瓷|青瓷|瓷器|陶艺|陶器|陶土).*")) found.add("陶瓷");
        if (title.matches(".*(龙井|茶艺|茶会|茶和天下|绿茶).*")) found.add("茶文化");
        found.removeAll(List.of("非遗","传统技艺"));
        return List.copyOf(found);
    }

    static List<String> likes(String text) {
        if (text.matches("(?s).*(?:[？?]|吗$|是不是|喜不喜欢).*")) return List.of();
        var m=LIKE.matcher(text);
        List<String> found=new ArrayList<>();
        while(m.find()) {
            String statement=m.group().split("但是?|不过|不喜欢|不爱看|没兴趣|不感兴趣",2)[0];
            found.addAll(topics(statement));
        }
        return found.stream().distinct().limit(4).toList();
    }

    Choice consent(String uid, boolean lock) {
        if (!available || GuestAccess.isGuest(uid)) return new Choice(false,0);
        return db.sql("SELECT enabled,epoch FROM guide_memory_consent WHERE member_id=?"+(lock?" FOR UPDATE":""))
            .param(uid).query((r,i)->new Choice(r.getBoolean(1),r.getLong(2))).optional().orElse(new Choice(false,0));
    }

    List<Preference> preferences(String uid) {
        if (!available || GuestAccess.isGuest(uid)) return List.of();
        return db.sql("""
            SELECT topic,strength,evidence FROM guide_interest i JOIN guide_memory_consent c USING(member_id)
            WHERE member_id=? AND enabled AND (evidence<>'read' OR updated_at>?)
            ORDER BY ABS(strength) DESC, updated_at DESC LIMIT 32
            """).params(uid,clock.millis()-90L*86400000)
            .query((r,i)->new Preference(r.getString(1),r.getInt(2),r.getString(3))).list();
    }

    private void set(String uid,boolean enabled) {
        db.sql("""
            INSERT INTO guide_memory_consent VALUES (?,?,1,?)
            ON DUPLICATE KEY UPDATE enabled=?,epoch=epoch+1,changed_at=?
            """).params(uid,enabled,clock.millis(),enabled,clock.millis()).update();
    }

    private void preference(String uid,String topic,int strength,String evidence) {
        db.sql("""
            INSERT INTO guide_interest VALUES (?,?,?,?,?)
            ON DUPLICATE KEY UPDATE strength=?,evidence=?,updated_at=?
            """).params(uid,topic,strength,evidence,clock.millis(),strength,evidence,clock.millis()).update();
    }

    @Transactional
    public void observe(String uid,long epoch,List<String> topics) {
        var current=consent(uid,true);
        if (!current.enabled || current.epoch!=epoch) return;
        for (String topic:topics) {
            db.sql("""
                INSERT INTO guide_interest VALUES (?,?,2,'read',?)
                ON DUPLICATE KEY UPDATE strength=IF(evidence='read',LEAST(4,strength+1),strength),
                updated_at=IF(evidence='read',?,updated_at)
                """).params(uid,topic,clock.millis(),clock.millis()).update();
        }
    }

    @Transactional
    public Reply command(String uid,String q,String raw,List<String> recent,boolean prompted) {
        boolean remember=q.matches("(请帮我|请|请你|帮我)?记住.+");
        if (GuestAccess.isGuest(uid)) return remember || q.contains("长期记忆") ? new Reply("登录后才能开启长期记忆。") : null;
        if (!available) return remember || q.contains("长期记忆") ? new Reply("这里还没开放长期记忆。") : null;
        if (q.matches("(帮我)?(开启|打开|启用|设置|了解一下|什么是)(长期)?记忆(功能)?|记住我的喜好")) {
            if (consent(uid,false).enabled) return new Reply("长期记忆已经开着啦。想看看我记下了什么吗？",List.of("查看记忆"),false);
            return new Reply("如果你愿意，我会根据咱们的聊天和反复读过的公开贴文，记下你感兴趣的主题，下次接着聊。随时可以问我记了什么，或者让我忘掉。要开启吗？",
                    List.of("同意开启长期记忆","暂时不用"),false);
        }
        if (q.equals("同意开启长期记忆") && !prompted) return new Reply("咱们先聊聊会记下哪些内容吧。",List.of("了解一下长期记忆"),false);
        if (q.equals("同意开启长期记忆") && prompted) {
            set(uid,true);
            return new Reply("好呀，以后我会慢慢记住你喜欢的东西。猜错了就告诉我吧。",List.of(),true);
        }
        if (q.matches("(关闭|停用|关掉)(长期)?记忆(功能)?")) {
            set(uid,false);
            return new Reply("好，我不再用这些记忆，也不记新的了。以前的记录还在，你也可以让我清空。",List.of("清空长期记忆"),true);
        }
        var c=consent(uid,true);
        if (q.matches("(你的)?(长期)?记忆(功能)?(开着|开启了?|打开了?)吗|你有(长期)?记忆(功能)?吗"))
            return c.enabled ? new Reply("开着呢。想听听我记下了什么吗？",List.of("查看记忆"),false)
                : new Reply("长期记忆还没开启。想了解一下吗？",List.of("了解一下长期记忆"),false);
        if (q.matches("(清空|删除全部|忘掉所有)(长期)?记忆")) {
            return new Reply("要把我记下的兴趣都删掉吗？删掉后就找不回来了。",List.of("确认清空长期记忆","算了"),false);
        }
        if (q.equals("确认清空长期记忆") && prompted) {
            set(uid,c.enabled);
            db.sql("DELETE FROM guide_interest WHERE member_id=?").param(uid).update();
            return new Reply("以前记下的兴趣都删掉了。",List.of(),true);
        }
        if (q.matches("你(都|还)?记(得|住|下|着)了?.{0,6}(什么|哪些).*|查看(长期)?记忆|你觉得我喜欢什么|你怎么知道(的|我喜欢.*)?|我的兴趣|我(都)?喜欢什么.*|我对什么感兴趣.*|你(还)?(了解我吗|记得我吗|对我有什么印象|知道我喜欢什么.*)|你(还)?记得我喜欢.*吗|你(还)?记(得|住|下)了?我的(喜好|兴趣|偏好).*|我的(长期)?记忆")) {
            if (!c.enabled) return new Reply("长期记忆还没开启。想听听我会记住什么吗？",List.of("了解一下长期记忆"),false);
            var saved=preferences(uid);
            if (saved.isEmpty()) return new Reply("我还没记下什么呢。");
            return new Reply(String.join("，",saved.stream().map(p->p.strength<0?"你说过不想看"+p.topic:
                    p.evidence.equals("read")?"看你读过几篇，我猜你对"+p.topic+"有点兴趣":"你跟我说过喜欢"+p.topic).toList())+"。要是猜错了，告诉我就好。");
        }
        if (q.matches("(请|帮我)?(忘记|忘掉|删除|别再记).{1,30}")) {
            List<String> keys=topics(q);
            if (keys.isEmpty()) return new Reply("想让我忘掉哪个兴趣？");
            set(uid,c.enabled);
            for (var key:keys) db.sql("DELETE FROM guide_interest WHERE member_id=? AND topic=?").params(uid,key).update();
            return new Reply("好，关于"+String.join("、",keys)+"的兴趣记录已经删掉了。",List.of(),true);
        }
        List<String> likes=likes(raw);
        if (!c.enabled) {
            if (remember) return new Reply("长期记忆还没开。要不要先听听我会记下什么？",List.of("了解一下长期记忆"),false);
            return null;
        }
        boolean reject=REJECT.matcher(q).find() && !raw.matches("(?s).*[?？].*") && !q.endsWith("吗");
        if (remember && likes.isEmpty() && !reject)
            return new Reply("我现在能记的是手艺和文化方面的兴趣，比如你喜欢刺绣或青瓷。");
        if (reject || !likes.isEmpty()) {
            var keys=new ArrayList<>(topics(q));
            keys.removeAll(likes);
            if (keys.isEmpty() && reject) {
                keys.addAll(recent);
                keys.removeAll(likes);
            }
            if (reject) {
                set(uid,true);
                for(String key:keys) if(!likes.contains(key)) preference(uid,key,-6,"corrected");
            }
            for(String key:likes) preference(uid,key,6,"said");
            if (reject && !keys.isEmpty()) return new Reply("原来是这样，我刚才想岔了。"+
                    (likes.isEmpty()?"那就不按这个给你推荐了。":"那下次咱们多聊聊"+likes.getFirst()+"吧。"),List.of(),true);
        }
        if (!likes.isEmpty() && (remember || q.length()<=20) && !q.matches(".*(推荐|找|想看|为什么|怎么|能不能).*"))
            return new Reply("原来你喜欢"+likes.getFirst()+"呀。下次碰上有意思的，咱们一起看看。",List.of("现在就找几篇"+likes.getFirst()+"的贴文"),false);
        return null;
    }
}
