package cn.neocraft.guide;

import cn.neocraft.community.Members;
import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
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

    GuideRuns(JdbcTemplate db, Members members, OriginPolicy origin, ObjectMapper json, Clock clock,
              @Value("${GUIDE_TRIP_ENABLED:true}") boolean enabled) {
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
    record Detail(Summary run,Trip trip,Map<String,Object> content) {
        Detail(Summary run,Trip trip){this(run,trip,null);}
    }
    record Marker(String id,String summary,double longitude,double latitude) {}

    @Scheduled(fixedDelay=3600000)
    void expire(){
        db.update("UPDATE guide_run SET status='failed' WHERE status='running' AND updated_at<?",clock.millis()-60000);
    }

    boolean canSuggest(String q){return enabled && travelIntent(q);}

    static boolean travelIntent(String q){
        return
            (!q.matches("(?s).*(站内阅读|站内导览|主题旅行|逛逛站内|不(?:想|用|要)?查|不(?:需要|想|要)开启).*") &&
              q.matches("(?s).*(天气|下雨|气温|下雪|降水|带伞|航班|机票|列车|动车|火车|高铁|车次|车票|酒店|宾馆|住宿|旅行简报|旅游规划|旅行规划|实地旅行|规划.{0,8}(出行|旅行|旅游|行程)|旅行计划|旅游计划|行程规划|出游计划|实地出行|安排.{0,8}(行程|旅行|旅游)|旅游攻略|机票.{0,10}酒店|酒店.{0,10}机票|从.{1,8}(飞|到|去).{1,14}[一二两三四五六七八九十0-9]天|想去.{1,12}(旅游|玩)|去.{1,10}玩.{0,4}天|[一二两三四五六七0-9]日游).*"));
    }

    Attempt start(String uid,Request req){
        if(!enabled)throw conflict("旅游规划暂未开放。");
        UUID id=req.runId()==null?UUID.randomUUID():req.runId();
        var params=new HashMap<String,String>();
        if (uid == null && req.runId() != null) throw bad("访客不能读取账号行程");
        var previous=req.runId()==null?null:read(uid,id);
        if(previous!=null&&!"trip".equals(previous.run().skill()))throw bad("简报类型不匹配");
        boolean editing=previous!=null&&previous.trip()!=null&&!previous.trip().items().isEmpty();
        long version=previous==null?0:previous.run().updatedAt();
        if(req.runVersion()!=null && req.runVersion()!=version)throw conflict("规划已更新，请重新打开后再试。");
        if(previous!=null&&previous.trip()!=null)params.putAll(previous.trip().params());
        if(editing){
            var pending=db.queryForObject("SELECT pending_detail FROM guide_run WHERE id=? AND member_id=?",
                String.class,id.toString(),uid);
            // A pending trip is a complete snapshot. A missing condition may have been withdrawn.
            if(pending!=null){
                params.clear();
                params.putAll(json.readValue(pending,Trip.class).params());
            }
            params.put("_editing","1");
        }
        Trip base=editing?previous.trip():null;
        if(uid==null && req.guestTrip()!=null){
            Trip draft=req.guestTrip();
            try { validate(draft); }
            catch (GuideRegistry.InvalidReply invalid) { throw bad("行程格式无效"); }
            if(draft.params().size()>64) throw bad("旅行偏好过多");
            draft.params().forEach((key,value)->{
                if(key.length()>48 || value==null || value.length()>500) throw bad("旅行偏好无效");
                if(!key.startsWith("_"))params.put(key,value);
            });
            if(!draft.items().isEmpty()){
                base=draft;
                params.put("_editing","1");
            }
        }
        if(uid==null || req.conversationId()!=null)params.put("_interactive","1");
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
        // Preparing a tool call is read-only. Only a result with planning
        // state is persisted, together with its accepted chat reply.
        return new Attempt(uid,id,req.id(),new TripInput(params,base),version,editing);
    }

    static void validate(Trip trip){
        if(trip==null||trip.status()==null||!Set.of("waiting","draft","done","cancelled").contains(trip.status())
            ||trip.summary()==null||trip.summary().length()>256||trip.params()==null||trip.items()==null||trip.links()==null
            ||trip.items().size()>50||trip.links().size()>24
            ||("done".equals(trip.status())&&(trip.links().isEmpty()||trip.items().isEmpty()))
            ||(!trip.items().isEmpty()&&!Set.of("draft","done").contains(trip.status()))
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
                    """,Math.max(clock.millis(),attempt.version()+1),attempt.uid(),attempt.id().toString(),attempt.version())!=1)
                    throw conflict("规划已更新或删除，请重新打开。");
                return;
            }
            if(trip.items().isEmpty()){
                if("waiting".equals(trip.status())&&db.update("""
                    UPDATE guide_run SET pending_detail=?,updated_at=?
                    WHERE member_id=? AND id=? AND updated_at=?
                    """,json.writeValueAsString(trip),Math.max(clock.millis(),attempt.version()+1),attempt.uid(),
                    attempt.id().toString(),attempt.version())!=1)
                    throw conflict("简报已更新或删除，请重新打开。");
                return;
            }
        }
        saveBrief(attempt,"trip",trip.status(),trip.summary(),trip,!trip.items().isEmpty());
    }

    // The storage contract does not depend on the content having itinerary fields.
    void saveBrief(Attempt attempt,String type,String status,String title,Object content,boolean saved){
        long now=Math.max(clock.millis(),attempt.version()+1);
        String jsonContent=json.writeValueAsString(content);
        if(attempt.version()==0){
            db.update("""
                INSERT INTO guide_run(id,member_id,skill,attempt,status,summary,detail,updated_at,saved)
                VALUES(?,?,?,?,?,?,?,?,?)
                """,attempt.id().toString(),attempt.uid(),type,attempt.token().toString(),status,title,jsonContent,now,saved);
            return;
        }
        if(db.update("""
            UPDATE guide_run SET status=?,summary=?,detail=?,updated_at=?,saved=?,pending_detail=NULL,attempt=?
            WHERE member_id=? AND id=? AND skill=? AND updated_at=?
            """,status,title,jsonContent,now,saved,attempt.token().toString(),attempt.uid(),
                attempt.id().toString(),type,attempt.version())!=1)
            throw conflict("简报已更新或删除，请重新打开。");
    }

    private Summary summary(java.sql.ResultSet row)throws java.sql.SQLException{
        return new Summary(row.getString("id"),row.getString("skill"),row.getString("status"),
            row.getString("summary"),row.getLong("updated_at"),Map.of());
    }

    private Detail read(String uid,UUID id){
        return db.query("SELECT * FROM guide_run WHERE member_id=? AND id=?",(rs,i)->{
            var data=rs.getString("detail");
            var run=summary(rs);
            if(!"trip".equals(run.skill()))return new Detail(run,null,data==null?null:
                json.readValue(data,new tools.jackson.core.type.TypeReference<Map<String,Object>>(){}));
            return new Detail(run,data==null?null:json.readValue(data,Trip.class));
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
            AND saved=TRUE ORDER BY updated_at DESC,id LIMIT 20 OFFSET ?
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
            WHERE member_id=? AND saved=TRUE AND skill='trip' AND status='done'
            AND JSON_TYPE(detail->'$.longitude') IN ('INTEGER','DOUBLE') ORDER BY updated_at DESC
            """,(rs,i)->new Marker(rs.getString(1),rs.getString(2),rs.getDouble(3),rs.getDouble(4)),
                members.require(req).id());
    }
}
