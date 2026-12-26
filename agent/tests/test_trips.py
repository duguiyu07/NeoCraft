import asyncio
import json
import time
from datetime import date, datetime, timedelta
from uuid import uuid4

import httpx
import pytest

from guide_agent.contracts import GuideRequest
from guide_agent.model import DEEPSEEK_ENDPOINT, Settings
from guide_agent.trips import plan
from guide_agent.mock_trips import parse
from guide_agent.itinerary import checked_order, validate, Schedule, build
from guide_agent.travel_sources import Ride, Sights, Place, Weather, hotels, rides, open_windows, forecast
from guide_agent.travel_tools import Result, Tools, ZONE
from guide_agent.travel_chat import travel_chat
from guide_agent.contracts import TripLink, TripItem


def request(query, params=None):
    return GuideRequest(requestId=uuid4(), traceId=uuid4(), deadlineAt=int((time.time()+25)*1000), expectedProviderId="test",
                        messages=[{"role":"user","content":query}],catalog=[],trip={"params":params or {}},
                        context={"purpose":"references","sources":[{"place":"浙江 · 杭州","title":"龙井","excerpt":"茶文化"}]})


def test_constraints():
    today = date(2026,12,17)
    p = parse({}, "从上海出发，两天，只去杭州，人均不超过1500元", today)
    assert p == {"city":"杭州","origin":"上海","days":"2","budget":"1500","basis":"人均"}
    assert parse(p, "12月27日", today)["date"]=="2026-12-27"
    assert parse(p, "2026-02-29", today)["date"]==""
    assert parse(p, "2人，改成三天", today)["people"]=="2"


@pytest.mark.asyncio
async def test_offline_options_and_draft(monkeypatch):
    monkeypatch.delenv("TAVILY_API_KEY",raising=False)
    settings=Settings("mock",DEEPSEEK_ENDPOINT,"mock","","test-key",1,True)
    first=await plan(settings,None,request("帮我规划旅行"))
    assert first.trip.status=="waiting" and first.suggestions[0]=="去杭州"
    draft=await plan(settings,None,request("你帮我选",first.trip.params))
    assert draft.trip.status=="draft" and not draft.trip.links
    assert "龙井" in draft.trip.items[0].title
    assert all(i.cost is None for i in draft.trip.items)
    assert (await plan(settings,None,request("结束规划",draft.trip.params))).trip.status=="cancelled"



SETTINGS=Settings("deepseek",DEEPSEEK_ENDPOINT,"model","synthetic","test-key",1,True)


def test_transport_preferences_and_dates():
    today=date(2026,12,17)
    assert parse({}, "旅游规划", today)=={}
    p=parse({}, "下周四从北京飞成都，3天2晚，两个人，不限预算", today)
    assert p==dict(date="2026-12-24",city="成都",origin="北京",days="3",people="2",budget="不限",likes="飞机")
    assert parse({}, "北京坐飞机到成都，12月30日至1月2日",today)["days"]=="4"
    assert parse({}, "从北京到上海，2026-12-24至2026-12-26",today)["days"]=="3"
    assert parse(p,"改成高铁",today)["likes"]=="高铁"
    assert parse(p,"明天",today)["date"]=="2026-12-18"


def test_no_fabricated_train_or_overlap():
    for answer in ('{"order":[1,2]}','{"order":[1,1]}','{"order":[0,true]}',
                   '{"order":[0,1],"flight":"G1234"}','{"order":[]}'):
        with pytest.raises(ValueError):
            checked_order(answer,2)
    row=TripItem(day=1,start="09:00",end="10:00",title="参观")
    for bad in ([row,row],[row.model_copy(update={"cost":100})],[row.model_copy(update={"end":"08:00"})]):
        with pytest.raises(ValueError):
            validate(Schedule(items=bad),1)


def model_reply(**decision):
    return httpx.Response(200,json={"choices":[{"message":{"content":json.dumps(decision)}}],
                                   "usage":{"prompt_tokens":170,"completion_tokens":38}})


def search_turn(days):
    return model_reply(action="plan",changes=dict(city="杭州",origin="上海",days=days,date="2099-03-12",
                                               budget=1500,basis="人均"),text="按你的出发日安排。")


def page(**data):
    return json.dumps(json.dumps(data, ensure_ascii=False), ensure_ascii=False)


def hotel_page(quote):
    query={"destinationModel":{"cityId":17},"checkInfoModel":{"checkInDate":"2099-03-12",
           "checkOutDate":"2099-03-13","roomNumber":1},"filterItems":[{"filterId":"29|1","filterValue":"1|2"}]}
    entry={"hotelInfo":{"nameInfo":{"name":"湖畔饭店"},"positionInfo":{"cityId":17,"mapCoordinate":[
           {"gcoordType":"BD09","latitude":"30.26","longitude":"120.15"}]}},
           "roomInfo":[{"guestInfo":{"adultCount":2},"summary":{},
                        "statusInfo":{"checkIn":"20990312","checkOut":"20990313"},
                        "priceInfo":{"currency":"CNY","price":191,"priceExplanation":quote}}]}
    return page(commonQuery=query,hotelList=[entry])


def test_hotel_checks_dates_occupancy_and_tax_total():
    args=(17,"2099-03-12","2099-03-13",2)
    sample=hotel_page("總額（連稅及附加費）：CNY202")
    assert hotels(sample,*args)[0].price==202
    assert not hotels(hotel_page("CNY 191"),*args)
    assert not hotels(hotel_page("總額（連稅及附加費）：USD202"),*args)
    for bad in ((*args[:3],1), (17,"2099-03-12","2099-03-14",2),(1,*args[1:])):
        with pytest.raises(ValueError):
            hotels(sample,*bad)
    multi=hotel_page("總額：CNY1,290\n1間 x 2晚（連稅及附加費）").replace("03-13","03-14").replace("20990313","20990314")
    assert hotels(multi,17,"2099-03-12","2099-03-14",2)[0].price==1290


def train_page(day):
    data = [None, {"data":2}, ["ShallowReactive",3], {"train-list":4},
            {"trains":5, "depCityName":6, "arrCityName":7, "depDate":8}, [9], "上海", "杭州", day,
            {"departTime":10, "arriveTime":11, "arrivalDays":12, "trainCode":13,
             "fromStation":14, "toStation":15, "seats":16},
            "09:00", "10:15", 0, "G123", "上海虹桥", "杭州东", [17],
            {"seatName":18, "num":19, "price":20}, "二等座", 2, 73]
    return '<script id="__NUXT_DATA__">'+json.dumps(data, ensure_ascii=False)+'</script>'


def flight_page():
    data=[None,{"data":2},["ShallowReactive",3],{"flight-list":4},
          {"flights":5,"departureCity":6,"arrivalCity":7,"date":8},[9],"北京","成都","2099-03-12",{}]
    for k,v in dict(departTime="08:30",arriveTime="11:30",departDate=data[8],arriveDate=data[8],
                    stops=0,isShared=False,crossDay=False,flightNo="CA1234",airline="国航",
                    depAirportName="首都",arrAirportName="双流",minPrice=320).items():
        data[9][k]=len(data)
        data.append(v)
    return '<script id="__NUXT_DATA__">'+json.dumps(data,ensure_ascii=False)+'</script>'


def test_exact_route_and_date_only():
    page=flight_page()
    args=("北京","成都","2099-03-12",True,2)
    assert rides(page,*args)[0].price==320
    with pytest.raises(ValueError):
        rides(page,"北京","重庆",*args[2:])
    with pytest.raises(ValueError):
        rides(page,"北京","成都","2099-03-13",True,2)
    assert not rides(page.replace("11:30","01:30"),*args)
    assert not rides(page.replace("320","-20"),*args)


def evidence(data):
    return Result(data,TripLink(title="来源",url="https://example.org/"+str(id(data)),at=1),"ok")


@pytest.mark.asyncio
async def test_receipts_repair_model_and_estimates():
    seen=[]
    def respond(req):
        seen.append(str(req.url))
        answer='{"order":[0,1]}' if len(seen)>1 else '{"order":[8],"cost":1}'
        return httpx.Response(200,json={"choices":[{"message":{"content":answer}}],
                                       "usage":{"prompt_tokens":170,"completion_tokens":38}})
    places=Sights(17,(Place("西湖",(30.28,120.15),0,"免费"),Place("茶馆",(30.28,120.15),50,"门票")))
    data={"sights":evidence(places),
          "out":evidence((Ride("CA1234","CA1234","07:00","09:00",320,True),)),
          "back":evidence((Ride("CA4321","CA4321","19:30","21:30",330,True),)),
          "hotel":evidence((Place("旅店",(30.28,120.15),300,"一晚"),)),
          "weather":evidence({"2099-03-12":Weather("雨",True)})}
    p=dict(city="杭州",origin="北京",people="2",budget="1000",basis="人均")
    dates=["2099-03-12","2099-03-13"]
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        run,usage=await build(SETTINGS,client,request("安排"),p,dates,data,[])
        assert run.status=="done" and usage.input_tokens==340 and usage.output_tokens==76
        assert "¥1700" in run.summary and len(run.links)==5
        assert run.items[1].start>="11:00" and run.items[-1].cost==660
        assert seen==[DEEPSEEK_ENDPOINT]*2
        p["basis"]="总计"
        over,_=await build(SETTINGS,client,request("安排"),p,dates,data,[])
        assert over.status=="draft" and "超预算 ¥700" in over.text
        del data["hotel"]
        partial,_=await build(SETTINGS,client,request("安排"),p,dates,data,[])
        assert "住宿" in partial.gaps and partial.items[0].cost==640


@pytest.mark.asyncio
async def test_late_success_does_not_reset_host_cooldown(monkeypatch):
    monkeypatch.setenv("GUIDE_TRIP_SEARCH_DAILY_LIMIT", "10")
    started = asyncio.Event()
    release = asyncio.Event()

    async def respond(req):
        if req.url.path == "/slow":
            started.set()
            await release.wait()
            return httpx.Response(200, text="ok")
        return httpx.Response(429)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        tools = Tools(client, "trace")
        def lookup(path):
            return tools.call("test", "https://example.org/" + path, "test", str)

        # Force distinct lock stripes regardless of the process hash seed.
        monkeypatch.setattr("guide_agent.travel_tools.hash", lambda key: int(key[0].endswith("/slow")), raising=False)
        slow = asyncio.create_task(lookup("slow"))
        await started.wait()
        assert (await lookup("busy")).state == "http_429"
        release.set()
        assert (await slow).state == "ok"
        assert (await lookup("next")).state == "cooldown"
        assert tools.pool.used == 2


@pytest.mark.asyncio
async def test_bounded_tools_cache_and_privacy(monkeypatch):
    monkeypatch.setenv("GUIDE_TRIP_SEARCH_DAILY_LIMIT","10")
    calls=[]
    def respond(req):
        if str(req.url)==DEEPSEEK_ENDPOINT:
            return search_turn(2)
        calls.append(req.url.host)
        assert "authorization" not in req.headers and "1500" not in str(req.url)
        if req.url.host=="hk.trip.com":
            return httpx.Response(200,text=hotel_page("總額（連稅及附加費）：CNY202"))
        return httpx.Response(503)
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        tools=Tools(client,"trace")
        p=dict(city="杭州",origin="当地",people="2",budget="1500",likes="不坐飞机")
        dates=["2099-03-12","2099-03-13"]
        data=await tools.collect(p,dates)
        assert data["hotel"].data[0].price==202 and data["sights"].state=="http_503"
        assert calls.count("you.ctrip.com")==2
        again=await tools.collect(p,dates)
        assert again["hotel"].state=="cache" and calls.count("hk.trip.com")==1
        assert data["hotel"].link.at==again["hotel"].link.at
    monkeypatch.setenv("GUIDE_TRIP_SEARCH_DAILY_LIMIT","0")
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        run=await plan(SETTINGS,client,request("从上海到杭州两天，2099-03-12，人均1500元"))
        assert run.trip.status=="draft" and not run.trip.links and "额度" in str(run.trip.notices)


@pytest.mark.asyncio
async def test_optional_search_is_not_a_quote(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY","test")
    def respond(req):
        if str(req.url)==DEEPSEEK_ENDPOINT:
            return search_turn(1)
        if req.url.host!="api.tavily.com":
            return httpx.Response(404)
        assert "龙井" not in json.loads(req.content)["query"]
        return httpx.Response(200,json={"results":[
            {"url":"https://www.ctrip.com.example.org/","title":"假来源","content":"100元"},
            {"url":"https://www.ctrip.com/example","title":"测试","content":"2099-03-12 票价 70元"}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        answer=await plan(SETTINGS,client,request("从上海到杭州一天，2099-03-12，人均1500元"))
    assert len(answer.trip.links)==1 and answer.trip.links[0].url=="https://www.ctrip.com/example"
    assert answer.trip.status=="draft" and not answer.trip.items


def test_season_and_entry_cutoff():
    rules=[{"dateDesc":"全年","openWeekRuleInfo":[{"weekTime":"周一","weekDesc":"不开放"}]},
           {"dateDesc":"每年11月1日-次年3月31日","openWeekRuleInfo":[
               {"weekTime":"周二–周日","weekDesc":"08:30-16:30开放（15:30停止入园）"}]},
           {"dateDesc":"元旦(2027年1月1日-2027年1月3日)","ruleTypeDesc":"特殊营业时间",
            "openWeekRuleInfo":[{"weekDesc":"不开放"}]}]
    assert open_windows(rules,date(2026,12,21))==()
    assert open_windows(rules,date(2026,12,24))==(("08:30","16:30","15:30"),)
    assert open_windows(rules,date(2027,1,2))==()
    assert open_windows(rules,date(2027,6,2)) is None


def test_forecast_location_and_precipitation():
    data={"latitude":30.27,"longitude":120.15,"daily":{
        "temperature_2m_min":[3.2],"temperature_2m_max":[10.2],
        "precipitation_probability_max":[83],"weather_code":[61],"time":["2099-03-12"]}}
    weather=forecast(json.dumps(data),"杭州")["2099-03-12"]
    assert weather.wet and "83%" in weather.text
    with pytest.raises(ValueError):
        forecast(json.dumps(data),"北京")


@pytest.mark.asyncio
async def test_model_outage_and_no_same_day_impossible_return():
    def outage(req):
        return httpx.Response(503)
    evidence_set={"sights":evidence(Sights(17,(Place("茶馆",(30.28,120.15),10,"门票"),
                                                Place("美术馆",(30.27,120.15),0,"免费")))),
                  "out":evidence((Ride("CA1234","CA1234","09:00","12:00",300,True),)),
                  "back":evidence((Ride("CA4321","CA4321","14:30","16:30",330,True),))}
    async with httpx.AsyncClient(transport=httpx.MockTransport(outage)) as client:
        schedule,usage=await build(SETTINGS,client,request("安排"),
            dict(city="杭州",origin="北京",people="1",budget="不限"),["2099-03-12"],evidence_set,[])
    assert schedule.status=="draft" and "返程" in schedule.gaps
    assert not usage.input_tokens and schedule.items[0].cost==300
    assert schedule.items[1].start>="14:00"

@pytest.mark.asyncio
async def test_model_decisions_for_delegation_budget_and_revision():
    answers = iter([
        dict(action="ask",changes={},text="想去哪儿？",suggestions=["帮我选吧"]),
        dict(action="plan",changes=dict(city="杭州",days=1,likes="未经用户确认的茶园偏好"),text="选杭州看茶园。",
             activities=[["龙井村","茶博馆"]]),
        dict(action="plan",changes=dict(budget="10000",strength="目标",basis="总计"),text="留出弹性。",
             activities=[["龙井村","茶博馆"]]),
        dict(action="plan",changes=dict(budget="不限"),text="放开预算。",
             activities=[["龙井村","茶博馆"]]),
    ])
    calls=[]
    def respond(req):
        assert str(req.url)==DEEPSEEK_ENDPOINT
        calls.append(json.loads(json.loads(req.content)["messages"][-1]["content"]))
        return model_reply(**next(answers))

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        params={"origin":"北京","date":"待定"}
        for query in ["旅游规划","帮我选吧","没有预算限制，最好不超过一万元","无限制"]:
            answer=await plan(SETTINGS,client,request(query,params))
            params=answer.trip.params
            assert answer.usage.input_tokens==170
            if query=="旅游规划":
                assert answer.trip.status=="waiting"
            else:
                assert params["city"]=="杭州" and params["origin"]=="北京" and "likes" not in params
                assert answer.trip.status=="draft" and answer.trip.items[0].title=="龙井村"
                assert all(i.source is None and i.cost is None for i in answer.trip.items)
    assert calls[1]["上轮状态"]["lastQuestion"]=="想去哪儿？"
    assert calls[3]["上轮状态"]["strength"]=="目标" and calls[3]["上轮状态"]["budget"]=="10000"
    assert params["budget"]=="不限" and "basis" not in params and "strength" not in params


@pytest.mark.asyncio
async def test_trip_classification_and_repair():
    from guide_agent.decisions import classify_trip
    calls=[]
    def respond(req):
        assert "茶文化" not in req.content.decode()
        calls.append(json.loads(req.content))
        return model_reply(trip="bad" if len(calls)==1 else True)

    body=request("找个安静的地方过两天")
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        result=await classify_trip(SETTINGS,client,body)
    assert result.planTrip
    assert result.usage.input_tokens==340 and result.usage.output_tokens==76


@pytest.mark.asyncio
async def test_invalid_decisions_cannot_access_tools_or_fall_back_to_regex():
    from guide_agent.model import BudgetExceeded, GatewayError
    calls=[]
    def respond(req):
        calls.append(str(req.url))
        return model_reply(action="plan",changes=dict(city="无效",days=11),text="出发")

    body=request("从上海到杭州一天，2099-03-12，人均1500元")
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(GatewayError):
            await plan(SETTINGS,client,body)
        body.budget=1
        with pytest.raises(BudgetExceeded):
            await plan(SETTINGS,client,body)
    assert calls==[DEEPSEEK_ENDPOINT]*2

@pytest.mark.asyncio
async def test_interactive_brief_preserves_missing_evidence(monkeypatch):
    monkeypatch.delenv("TAVILY_API_KEY", raising=False)
    async def collect(*args, **kwargs):
        return {"out": evidence((Ride("G1", "G1", "07:00", "08:00", 100, False),)),
                "hotel": Result(state="timeout")}

    monkeypatch.setattr(Tools, "collect", collect)
    params = dict(city="杭州", origin="上海", days="2", date="2099-03-12", people="2",
                  budget="1500", _interactive="1")
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: search_turn(2))) as client:
        answer = await plan(SETTINGS, client, request("生成旅行简报", params))
    assert answer.trip.items
    assert "住宿查询 · 查询超时" in answer.trip.notices


@pytest.mark.asyncio
async def test_model_can_skip_arranged_transport_and_lodging(monkeypatch):
    monkeypatch.setenv("GUIDE_TRIP_SEARCH_DAILY_LIMIT","10")
    monkeypatch.delenv("TAVILY_API_KEY",raising=False)
    calls=[]
    def respond(req):
        calls.append(req.url.host)
        if str(req.url)==DEEPSEEK_ENDPOINT:
            return model_reply(action="plan", changes=dict(city="杭州",origin="北京",date="2099-03-12",days=2,
                               transport="自理",lodging="自理"),text="只安排白天的活动。")
        assert req.url.host=="you.ctrip.com"
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        answer=await plan(SETTINGS,client,request("票已买好，住朋友家，想逛杭州"))
    assert "北京出发" in answer.text and "住宿自理" in str(answer.trip.notices)
    assert "城际交通自理" in str(answer.trip.notices) and "you.ctrip.com" in calls


@pytest.mark.asyncio
async def test_chat_is_not_a_trip():
    from guide_agent.decisions import classify_trip
    body=request("我只想随便聊聊")
    body.trip=None
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req:model_reply(trip=False))) as client:
        result=await classify_trip(SETTINGS,client,body)
    assert not result.planTrip


@pytest.mark.asyncio
async def test_confirm_and_edit_middle_day():
    settings=Settings("mock",DEEPSEEK_ENDPOINT,"mock","","test-key",1,True)
    prompt = await plan(settings,None,request("从上海出发去杭州三天，2人，合计一万元，日期待定",{"_interactive":"1"}))
    assert prompt.trip.params["budget"] == "10000"
    assert prompt.trip.status == "waiting" and "生成旅行简报" in prompt.suggestions
    original = (await plan(settings,None,request("生成旅行简报",prompt.trip.params))).trip
    assert {i.day for i in original.items} == {1,2,3}
    async def ask(q):
        body=request(q,{**original.params,"_editing":"1"})
        body.trip.previous=original
        return (await plan(settings,None,body)).trip
    assert not (await ask("第二天还有什么其他安排？")).items
    replacement = await ask("把第二天改成海边")
    assert replacement.params["days"]=="3"
    assert [i for i in replacement.items if i.day!=2]==[i for i in original.items if i.day!=2]
    assert any(i.day==2 and "海边" in i.title for i in replacement.items)


@pytest.mark.asyncio
async def test_flexible_sample_prices(monkeypatch):
    from guide_agent.brief import flexible
    async def collect(self,p,dates,timeout):
        assert dates == ["2026-12-24","2026-12-25"]
        return {"out":evidence((Ride("a","a","07:00","08:00",310,True),
                                Ride("b","b","07:00","08:00",420,True),
                                Ride("c","c","07:00","08:00",680,False)))}
    monkeypatch.setattr(Tools,"collect",collect)
    p={"city":"杭州","days":"2","people":"2","date":"待定"}
    rows=[]
    async with httpx.AsyncClient() as client:
        links=await flexible(client,request("请直接生成"),p,date(2026,12,17),rows)
    assert p["date"]=="待定" and len(links)==1 and rows[0].source==0
    assert "¥620–840" in rows[0].detail and "样本 2026-12-24" in rows[0].detail


def test_reference_limits():
    from guide_agent.contracts import Context
    from pydantic import ValidationError
    sources=[{"title":str(i),"place":"杭州","excerpt":f"来源 {i}"} for i in range(11)]
    assert len(Context(purpose="references",sources=sources[:10]).sources)==10
    with pytest.raises(ValidationError):
        Context(purpose="references",sources=sources)
    with pytest.raises(ValidationError):
        Context(purpose="recommend",sources=sources[:4])

@pytest.mark.asyncio
async def test_travel_chat_uses_only_requested_tool_and_no_brief(monkeypatch):
    monkeypatch.setenv("GUIDE_TRIP_WEATHER", "true")
    monkeypatch.setenv("GUIDE_TRIP_SEARCH_DAILY_LIMIT", "20")
    day = (datetime.now(ZONE).date()+timedelta(days=1)).isoformat()
    calls = []

    def respond(req):
        calls.append(req.url.path)
        if req.url.host == "api.open-meteo.com":
            return httpx.Response(200, json={"latitude":30.26, "longitude":120.15,
                "daily":{"time":[day], "temperature_2m_min":[10], "temperature_2m_max":[18],
                         "precipitation_probability_max":[70], "weather_code":[51]}})
        if req.url.host == "hk.trip.com":
            return httpx.Response(200, text=hotel_page("總額（連稅及附加費）：CNY202"))
        if "/flight/" in req.url.path:
            return httpx.Response(200, text=flight_page())
        if "/train/" in req.url.path:
            return httpx.Response(200, text=train_page(day))
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        for text, path, expected in [
            ("杭州明天会下雨吗？", "/forecast", "70%"),
            ("查2099-03-12北京到成都的机票", "/flight/", "CA1234"),
            ("查一下明天上海到杭州的高铁", "/train/", "G123 二等座"),
            ("查明天三人上海到杭州的火车票", "/train/", "没有查到"),
            ("查杭州2099-03-12两人住一晚的酒店", "/hotels/", "202"),
        ]:
            calls.clear()
            reply = await travel_chat(SETTINGS, client, request(text))
            assert reply.trip is None and reply.outcome == "lookup"
            assert expected in reply.text, reply.text
            assert len(calls) == 1 and path in calls[0], calls
        calls.clear()
        reply = await travel_chat(SETTINGS, client, request("查明天的高铁"))
        assert "出发地" in reply.text and "预算" not in reply.text and not calls
        q = request("上海到杭州")
        q.messages = request("查明天的高铁").messages + [q.messages[0].model_copy(
            update={"role":"assistant","content":reply.text})] + q.messages
        continued = await travel_chat(SETTINGS, client, q)
        assert continued.trip is None and "G123" in continued.text
        # The identical route/date query should be served from the shared cache.
        assert not calls


@pytest.mark.asyncio
async def test_lookups_in_existing_brief_leave_it_untouched_and_allow_chat():
    config = Settings("mock", DEEPSEEK_ENDPOINT, "mock", "", "test-key", 1, True)
    params = {"city":"杭州", "date":"2099-03-12", "people":"2", "lastQuestion":"你喜欢什么？"}
    query = request("查一下行程第二天的天气", params)
    reply = await travel_chat(config, None, query)
    assert reply.outcome == "lookup" and "2099-03-13" in reply.text
    assert not reply.trip and query.trip.params == params
    for ordinary in ("讲个故事吧", "解释一下 B 树的查找", "把示例改成 Python"):
        assert not (await travel_chat(config, None, request(ordinary, params))).trip
    missing = await travel_chat(config, None, request("查杭州2099-02-30的酒店"))
    assert "有效日期" in missing.text and not missing.trip


@pytest.mark.asyncio
async def test_single_lookup_timeout_has_no_prices_or_trip():
    def timeout(req):
        assert "/flight/" in req.url.path
        raise httpx.ReadTimeout("offline")
    async with httpx.AsyncClient(transport=httpx.MockTransport(timeout)) as client:
        reply = await travel_chat(SETTINGS, client, request("查2099-03-12北京到成都的航班"))
        assert not reply.trip and "没有查到" in reply.text and "¥" not in reply.text


@pytest.mark.asyncio
async def test_question_about_departure_preserves_direction_and_hotel_dates():
    calls = []

    def respond(req):
        calls.append(req.url)
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        q = request("查明天去杭州的高铁")
        prompt = await travel_chat(SETTINGS, client, q)
        assert "出发地" in prompt.text and not calls
        q.messages += [q.messages[0].model_copy(update={"role":"assistant", "content":prompt.text}),
                       request("上海").messages[0]]
        await travel_chat(SETTINGS, client, q)
        assert calls[0].path == "/travel/train/shanghai-hangzhou"
        await travel_chat(SETTINGS, client, request("查杭州2099-03-12至2099-03-14两人的酒店"))
        assert calls[-1].params["checkout"] == "2099-03-14"
        assert calls[-1].params["adult"] == "2"
