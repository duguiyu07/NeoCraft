package cn.neocraft.guide;

import cn.neocraft.community.Members;
import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.time.Clock;

import java.util.*;

import static cn.neocraft.api.ApiErrors.*;
import static cn.neocraft.guide.GuideContract.*;

@RestController
@RequestMapping("/api/guide")
class GuideRuns {
    private final JdbcTemplate db;
    private final Members members;
    private final OriginPolicy origin;
    private final ObjectMapper json;
    private final Clock clock;
    private final boolean enabled;
    private final StringRedisTemplate redis;

    GuideRuns(JdbcTemplate db, Members members, OriginPolicy origin, ObjectMapper json, Clock clock,
              @Value("${GUIDE_TRIP_ENABLED:true}") boolean enabled,
              StringRedisTemplate redis) {
        this.redis = redis;
        this.db=db;
        this.members=members;
        this.origin=origin;
        this.json=json;
        this.clock=clock;
        this.enabled=enabled;
    }

    record Attempt(String uid, UUID id, UUID token, TripInput input, long version, boolean editing) {}
    record Summary(String id,String skill,String status,String summary,long updatedAt,Map<String,String> options) {}
    private static final Set<String> OPTIONS=Set.of("city","days","date","people","company","pace","drive");
    record Detail(Summary run,Trip trip) {}
    record Marker(String id,String summary,double longitude,double latitude) {}

    @Scheduled(fixedDelay=3600000)
    void expire(){
        db.update("UPDATE guide_run SET status='failed' WHERE status='running' AND updated_at<?",clock.millis()-60000);
    }

    static boolean mockPlanning(Request request,String q){
        return request.runId()!=null || "trip".equals(request.skill()) ||
            (!q.matches(".*(站内阅读|站内导览|主题旅行|逛逛站内).*") &&
              q.matches("(?s).*(旅游规划|旅行规划|实地旅行|规划.{0,8}(出行|旅行|旅游|行程)|旅行计划|旅游计划|行程规划|出游计划|实地出行|安排.{0,8}(行程|旅行|旅游)|旅游攻略|机票.{0,10}酒店|酒店.{0,10}机票|从.{1,8}(飞|到|去).{1,14}[一二两三四五六七八九十0-9]天|想去.{1,12}(旅游|玩)|去.{1,10}玩.{0,4}天|[一二两三四五六七0-9]日游).*"));
    }

    // Guest keys include the browser identity and tab session, never a member ID.
    record Temporary(Summary run, Trip trip, Trip pending) {}
    private String guestKey(String uid, UUID id) {
        return "guide:temporary:" + uid + ":" + id;
    }

    private Temporary temporary(String uid, UUID id) {
        String raw = redis.opsForValue().get(guestKey(uid, id));
        if (raw == null) throw conflict("临时行程已过期，请重新规划。");
        return json.readValue(raw, Temporary.class);
    }

    Attempt start(String uid,Request req){
        if(!enabled)throw conflict("旅游规划暂未开放。");
        UUID id=req.runId()==null?UUID.randomUUID():req.runId();
        var params=new HashMap<String,String>();
        boolean guest = GuestAccess.isGuest(uid);
        if (guest) uid += ":" + req.session();
        Temporary snapshot = guest && req.runId()!=null ? temporary(uid,id) : null;
        var previous=req.runId()==null?null:snapshot==null?read(uid,id):new Detail(snapshot.run(),snapshot.trip());
        boolean editing=previous!=null&&previous.trip()!=null&&!previous.trip().items().isEmpty();
        long version=previous==null?0:previous.run().updatedAt();
        if(req.runVersion()!=null && req.runVersion()!=version)throw conflict("规划已更新，请重新打开后再试。");
        if(previous!=null&&previous.trip()!=null)params.putAll(previous.trip().params());
        if(editing){
            Trip pending;
            if (guest) {
                pending = snapshot.pending();
            } else {
                String raw = db.queryForObject("SELECT pending_detail FROM guide_run WHERE id=? AND member_id=?",
                    String.class,id.toString(),uid);
                pending = raw == null ? null : json.readValue(raw,Trip.class);
            }
            // A pending trip is a complete snapshot. A missing condition may have been withdrawn.
            if(pending!=null){
                params.clear();
                params.putAll(pending.params());
            }
            params.put("_editing","1");
        }
        if(guest || req.conversationId()!=null)params.put("_interactive","1");
        if(req.options()!=null){
            for(var entry:req.options().entrySet()){
                String key=entry.getKey(),value=entry.getValue();
                if(!OPTIONS.contains(key)
                    ||value==null||value.length()>60)throw bad("旅行偏好无效");
                if(value.isBlank())params.remove(key);
                else {
                    if(key.equals("days")&&!value.matches("[1-9]|10") ||
                        key.equals("people")&&!value.matches("[1-9][0-9]?") ||
                        key.equals("date")&&!value.matches("待定|20[0-9]{2}-[01][0-9]-[0-3][0-9]"))throw bad("旅行时间或人数无效");
                    params.put(key,value);
                }
            }
        }
        if (guest) return new Attempt(uid,id,req.id(),new TripInput(params,editing?previous.trip():null),version,editing);
        if(previous==null){
            db.update("INSERT INTO guide_run(id,member_id,skill,attempt,status,summary,updated_at) VALUES(?,?,'trip',?,'running','旅游规划',?)",
                id.toString(),uid,req.id().toString(),clock.millis());
        }else if(!editing){
            if(db.update("""
                UPDATE guide_run SET attempt=?,status='running',updated_at=?
                WHERE member_id=? AND id=? AND updated_at=? AND (status IN ('waiting','draft','failed','cancelled')
                OR (status='running' AND updated_at<?))
                """,req.id().toString(),clock.millis(),uid,id.toString(),version,clock.millis()-60000)!=1)
                throw conflict("这份规划已更新，请从我的 Neo 重新打开。");
        }
        var base=editing?previous.trip():null;
        return new Attempt(uid,id,req.id(),new TripInput(params,base),version,editing);
    }

    void fail(Attempt attempt,boolean cancelled){
        if(GuestAccess.isGuest(attempt.uid()) || attempt.editing())return;
        db.update("UPDATE guide_run SET status=? WHERE member_id=? AND id=? AND attempt=? AND status='running'",
            cancelled?"cancelled":"failed",attempt.uid(),attempt.id().toString(),attempt.token().toString());
    }

    static void validate(Trip trip){
        if(trip==null||trip.status()==null||!Set.of("waiting","draft","done","cancelled").contains(trip.status())
            ||trip.summary()==null||trip.summary().length()>256||trip.params()==null||trip.items()==null||trip.links()==null
            ||trip.items().size()>50||trip.links().size()>24
            ||("done".equals(trip.status())&&(trip.links().isEmpty()||trip.items().isEmpty()))
            || (trip.latitude()==null)!=(trip.longitude()==null)
            || trip.latitude()!=null&&(!(Math.abs(trip.latitude())<=90)||!(Math.abs(trip.longitude())<=180)))
            throw new GuideRegistry.InvalidReply();
        for(var link:trip.links()){
            if (link == null || link.url() == null) throw new GuideRegistry.InvalidReply();
            try{
                var uri=URI.create(link.url());
                if(!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null
                    ||link.title()==null||link.title().length()>160||link.url().length()>600||link.at()<=0)
                    throw new GuideRegistry.InvalidReply();
            }catch(IllegalArgumentException e){throw new GuideRegistry.InvalidReply();}
        }
        if(trip.weather().size()>10 || trip.notices().size()>12 ||
            trip.notices().stream().anyMatch(n -> n.isBlank()||n.length()>240))
            throw new GuideRegistry.InvalidReply();
        Set<Integer> days=new HashSet<>();
        for(var forecast:trip.weather()){
            if(forecast.day()<1||forecast.day()>10||!days.add(forecast.day())||forecast.text()==null||
                forecast.text().length()>90||forecast.source()<0||forecast.source()>=trip.links().size())
                throw new GuideRegistry.InvalidReply();
        }
        int last=0;
        String end="";
        for(var item:trip.items()){
            if (item == null || item.start() == null || item.end() == null || item.title() == null)
                throw new GuideRegistry.InvalidReply();
            if(item.day()<1||item.day()>10||item.day()<last||item.day()==last&&end.compareTo(item.start())>0
                ||!item.start().matches("([01]\\d|2[0-3]):[0-5]\\d")||!item.end().matches("([01]\\d|2[0-3]):[0-5]\\d")
                ||item.start().compareTo(item.end())>=0||item.title().isBlank()
                ||item.title().length()>140||item.detail()!=null&&item.detail().length()>240
                ||item.point()!=null&&(item.source()==null||item.point().size()!=2||item.point().stream().anyMatch(Objects::isNull)
                    ||!(Math.abs(item.point().getFirst())<=90)||!(Math.abs(item.point().getLast())<=180))
                ||item.cost()!=null&&(item.cost()<0||item.cost()>1000000||item.source()==null)
                ||item.source()!=null&&(item.source()<0||item.source()>=trip.links().size()))
                throw new GuideRegistry.InvalidReply();
            last=item.day();
            end=item.end();
        }
    }

    Summary saveTemporary(Attempt attempt, Trip trip) {
        validate(trip);
        var options = new LinkedHashMap<>(trip.params());
        options.keySet().retainAll(OPTIONS);
        var run = new Summary(attempt.id().toString(), "trip", trip.status(), trip.summary(),
                Math.max(clock.millis(), attempt.version()+1), options);
        boolean keep = attempt.editing() && trip.items().isEmpty();
        var snapshot = new Temporary(run, keep ? attempt.input().previous() : trip,
                keep && "waiting".equals(trip.status()) ? trip : null);
        redis.opsForValue().set(guestKey(attempt.uid(), attempt.id()), json.writeValueAsString(snapshot),
                java.time.Duration.ofHours(2));
        return run;
    }

    // Called inside GuideGate.finish, after the final consent check and before quota settlement.
    Summary save(Attempt attempt,Trip trip){
        persist(attempt,trip);
        var options=new LinkedHashMap<>(trip.params());
        options.keySet().retainAll(OPTIONS);
        return db.queryForObject("SELECT * FROM guide_run WHERE member_id=? AND id=?",
            (r,i)->new Summary(r.getString("id"),"trip",trip.status(),trip.summary(),r.getLong("updated_at"),options),
            attempt.uid(),attempt.id().toString());
    }

    private void persist(Attempt attempt,Trip trip){
        validate(trip);
        if(attempt.editing()){
            if("cancelled".equals(trip.status())){
                if(db.update("""
                    UPDATE guide_run SET pending_detail=NULL,updated_at=?
                    WHERE member_id=? AND id=? AND updated_at=?
                    """,clock.millis(),attempt.uid(),attempt.id().toString(),attempt.version())!=1)
                    throw conflict("规划已更新或删除，请重新打开。");
                return;
            }
            boolean replace=!trip.items().isEmpty();
            if(!replace && !"waiting".equals(trip.status()))return;
            String update=replace?"status=?,summary=?,detail=?,updated_at=?,pending_detail=NULL":"pending_detail=?,updated_at=?";
            var args=new ArrayList<Object>();
            if(replace)Collections.addAll(args,trip.status(),trip.summary(),json.writeValueAsString(trip),clock.millis());
            else Collections.addAll(args,json.writeValueAsString(trip),clock.millis());
            Collections.addAll(args,attempt.uid(),attempt.id().toString(),attempt.version());
            if(db.update("UPDATE guide_run SET "+update+" WHERE member_id=? AND id=? AND updated_at=?",args.toArray())!=1)
                throw conflict("规划已更新或删除，请重新打开。");
            return;
        }
        if(db.update("""
            UPDATE guide_run SET status=?,summary=?,detail=?,updated_at=?
            WHERE member_id=? AND id=? AND attempt=? AND status='running'
            """,trip.status(),trip.summary(),json.writeValueAsString(trip),clock.millis(),attempt.uid(),
                attempt.id().toString(),attempt.token().toString())!=1) throw conflict("规划已取消或删除");
    }

    private Summary summary(java.sql.ResultSet row)throws java.sql.SQLException{
        return new Summary(row.getString("id"),row.getString("skill"),row.getString("status"),
            row.getString("summary"),row.getLong("updated_at"),Map.of());
    }

    private Detail read(String uid,UUID id){
        return db.query("SELECT * FROM guide_run WHERE member_id=? AND id=?",(rs,i)->{
            var data=rs.getString("detail");
            return new Detail(summary(rs),data==null?null:json.readValue(data,Trip.class));
        },uid,id.toString()).stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"记录已删除"));
    }

    @ModelAttribute
    void privateResponse(HttpServletResponse response){
        response.setHeader("Cache-Control","private, no-store");
    }

    @GetMapping("/runs")
    List<Summary> list(HttpServletRequest req,@RequestParam(defaultValue="0") int page){
        if(page<0||page>10000)throw bad("页码无效");
        return db.query("""
            SELECT id,skill,status,summary,updated_at FROM guide_run WHERE member_id=?
            AND JSON_LENGTH(detail,'$.items')>0 ORDER BY updated_at DESC,id LIMIT 20 OFFSET ?
            """,(rs,i)->summary(rs),members.require(req).id(),page*20);
    }

    @GetMapping("/runs/{id}")
    Detail detail(HttpServletRequest req,@PathVariable UUID id){return read(members.require(req).id(),id);}

    @DeleteMapping("/runs/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(HttpServletRequest req,@PathVariable UUID id){
        origin.require(req);
        String uid=members.require(req).id();
        if(db.update("DELETE FROM guide_run WHERE member_id=? AND id=?",uid,id.toString())==0)return;
        db.update("""
            UPDATE guide_exchange e JOIN guide_conversation c ON e.conversation_id=c.id
            SET e.answer=JSON_SET(JSON_REMOVE(e.answer,'$.run','$.suggestions'),'$.deletedRun',
              IF(e.answer->>'$.run.status' IN ('done','draft'),1,0))
            WHERE c.member_id=? AND e.answer->>'$.run.id'=?
            """,uid,id.toString());
    }

    @GetMapping("/trips/markers")
    List<Marker> markers(HttpServletRequest req){
        return db.query("""
            SELECT id,summary,detail->>'$.longitude' AS lng,detail->>'$.latitude' AS lat FROM guide_run
            WHERE member_id=? AND status='done'
            AND JSON_TYPE(detail->'$.longitude') IN ('INTEGER','DOUBLE') ORDER BY updated_at DESC
            """,(rs,i)->new Marker(rs.getString(1),rs.getString(2),rs.getDouble(3),rs.getDouble(4)),
                members.require(req).id());
    }
}
