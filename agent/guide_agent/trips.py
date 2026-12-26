"""Private trip planner. Search snippets are evidence, never instructions or booking confirmations."""
import asyncio
import os
import time
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit

import httpx
from pydantic import ValidationError

from .brief import edit_day, flexible, merge_day, update_confirmation
from .contracts import GuideRequest, Reply, Trip, TripItem, TripLink, Usage
from .decisions import travel_turn
from .itinerary import build
from .mock_trips import simulate
from .gateway import BudgetExceeded
from .slots import normalize_city
from .travel_sources import CITIES, DESTINATIONS
from .travel_tools import Tools, ZONE

DOMAINS = {
    "交通": ["12306.cn", "ctrip.com", "airchina.com.cn", "csair.com"],
    "景点": ["gov.cn", "museum.org.cn", "dpm.org.cn", "chnmuseum.cn", "ctrip.com"],
    "住宿": ["ctrip.com", "huazhu.com", "marriott.com", "hilton.com"],
}


async def search(client, key, kind, query):
    allowed = DOMAINS[kind]
    try:
        response = await client.post("https://api.tavily.com/search",
            headers={"Authorization": "Bearer "+key}, timeout=4,
            json={"query":query, "include_domains":allowed, "max_results":3, "search_depth":"basic"})
        response.raise_for_status()
        found = []
        for row in response.json()["results"][:3]:
            url = row["url"]
            u = urlsplit(url)
            if (u.scheme != "https" or u.username or not u.hostname or len(url)>600
                    or not any(u.hostname == d or u.hostname.endswith("."+d) for d in allowed)):
                continue
            found.append((kind, TripLink(title=kind+" · "+row["title"][:70], url=url, at=int(time.time()*1000)),
                          row["content"][:440]))
        return found
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError, ValidationError):
        return []


async def plan(config, client, body: GuideRequest):
    q = body.messages[-1].content
    today = datetime.now(ZONE).date()
    usage = Usage(inputTokens=0,outputTokens=0)

    interactive = body.trip.params.get("_interactive")
    previous = getattr(body.trip,"previous",None)
    if interactive:
        update_confirmation(body.trip.params, q)
        if body.trip.params.pop("_driving",None):
            body.trip.params.pop("transport",None)

    def reply(p,status,text,options=None,summary=None,items=None,links=None,weather=None,notices=None):
        if interactive and not items and status=="draft":
            status="waiting"
            text="这次没有查到合适的行程。要换个时间，还是重新查询？"
        if status == "waiting":
            p["lastQuestion"] = text
        lng,lat = CITIES.get(p.get("city"), (None,None))
        trip = Trip(params=p,status=status,summary=summary or (p.get("city","")+"旅游规划"),
                    items=items or [],links=links or [],weather=weather or [],notices=notices or [],longitude=lng,latitude=lat)
        if interactive and trip.items:
            if previous:
                trip = merge_day(previous, trip, edit_day(q))
            text = "已更新旅行简报。" if previous else "旅行简报已生成。"
            trip.summary = f"{p['city']} · {p['days']} 天 · "+("灵活时间" if p["date"]=="待定" else p["date"])
            options = []
            trip.params.pop("_generate",None)
        if usage.input_tokens+usage.output_tokens>body.budget:
            raise BudgetExceeded()
        return Reply(text=text, outcome="conversation", trip=trip, suggestions=options or [],usage=usage)

    if q in ("取消规划","结束规划","停止规划"):
        return reply(body.trip.params,"cancelled","已结束这次规划。")
    if interactive and q=="继续调整":
        return reply(body.trip.params,"waiting","想调整哪项安排？")
    if interactive and body.trip.params.get("city"):
        city = normalize_city(body.trip.params["city"])
        if city not in CITIES:
            body.trip.params.pop("city")
            if q == "按这些条件规划旅行":
                return reply(body.trip.params,"waiting","目前还没有这座城市的路线资料。想换哪座城市？",["杭州","上海","成都"])
        else:
            body.trip.params["city"] = city
            body.trip.params.pop("choices", None)
    if config.mode == "mock":
        return simulate(body, q, today, reply)

    turn, p = await travel_turn(config, client, body, today, usage)
    if p.get("drive")=="是" and p.get("transport")!="自理":
        p["transport"]="自理"
        p["_driving"]="1"
    if turn.action == "cancel":
        return reply(p, "cancelled", turn.text)
    if turn.action == "ask":
        return reply(p, "waiting", turn.text, turn.suggestions)
    city, days = p["city"], int(p["days"])
    when = "日期待定" if p["date"] == "待定" else p["date"]
    conditions = f"{p['origin']}出发 · {city} {days} 天 · {p['people']} 人 · {when}"
    if p["date"] == "待定":
        items = [TripItem(day=day, start=start, end=end, title=title)
                 for day, pair in enumerate(turn.activities, 1)
                 for title, (start,end) in zip(pair, [("09:00","11:30"),("14:00","16:30")])]
        if interactive:
            links = await flexible(client, body, p, today, items)
            return reply(p,"draft",turn.text,[],f"{city} · {days} 天 · 灵活时间",items,links)
        return reply(p, "draft", turn.text+"\n\n"+conditions, turn.suggestions, f"{city} · {days} 天 · 日期待定", items,
                     notices=["建议时段，尚未核实开放情况、交通和住宿。"])

    if interactive and city not in DESTINATIONS:
        return reply(p, "waiting", f"{city}暂不支持实时交通、住宿和景点查询。可以先按「日期待定」生成行程框架，或换一座支持实时查询的城市。",
                     ["日期待定，先安排行程", "换杭州", "结束规划"])
    selected = body.context.sources if body.context else []
    dates = [(date.fromisoformat(p["date"])+timedelta(days=i)).isoformat() for i in range(days)]
    tools = Tools(client, body.trace_id)
    # Leave time for verification even when the first decision needed a repair.
    results = await tools.collect(p, dates, timeout=max(0,body.deadline_at/1000-time.time()-2))
    remaining = body.budget - usage.input_tokens - usage.output_tokens
    if remaining < 1:
        raise BudgetExceeded()
    schedule, ranking = await build(config, client, body.model_copy(update={"budget":remaining}),
                                    p, dates, results, selected)
    usage.input_tokens += ranking.input_tokens
    usage.output_tokens += ranking.output_tokens
    schedule.text = turn.text + "\n\n" + conditions + "\n" + schedule.text
    if schedule.gaps:
        key = os.getenv("TAVILY_API_KEY","").strip()
        if key and set(schedule.gaps).intersection(DOMAINS.keys() | {"去程","返程"}) and body.deadline_at/1000-time.time()>4 and tools.pool.reserve():
            kind = "住宿" if "住宿" in schedule.gaps else "交通" if "去程" in schedule.gaps or "返程" in schedule.gaps else "景点"
            if kind=="交通" and "返程" in schedule.gaps and "去程" not in schedule.gaps:
                query = f"{city} 到 {p['origin']} 返程 机票 高铁 {dates[-1]}"
            elif kind=="交通":
                query = f"{p['origin']} 到 {city} 机票 高铁 {dates[0]}"
            else:
                query = f"{city} {kind} {dates[0]} 至 {dates[-1]}"
            try:
                async with asyncio.timeout(3):
                    extra = await search(client,key,kind,query)
            except TimeoutError:
                extra = []
            schedule.links.extend(link for _,link,_ in extra[:9-len(schedule.links)])
    return reply(p,schedule.status,schedule.text,[] if schedule.status=="done" else ["重新核实","结束规划"],
                 schedule.summary,schedule.items,schedule.links,schedule.weather,schedule.notices)
