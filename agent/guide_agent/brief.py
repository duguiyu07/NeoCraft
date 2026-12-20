"""Conversation decisions and evidence-backed flexible-date estimates."""
from datetime import timedelta
import math
import re
import time

from .contracts import TripItem
from .slots import CITY
from .travel_sources import distance, CITIES
from .travel_tools import Tools


def destination_prompt(p):
    names = p.get("choices")
    if not names:
        return None
    cities = list(dict.fromkeys(CITY.findall(names)))[:3]
    if cities:
        return (f"提到的目的地有{names}。这版一次安排一个目的地。想先规划哪一站？",
                ["先规划"+city for city in cities])
    return f"你提到了{names}。目前一次只能规划一个已收录的目的地城市，想先规划哪座城市？", []


def update_confirmation(p, question):
    """Apply the same confirmation rules before and after resolving travel preferences."""
    if re.search(r"直接.{0,6}(出|生成|做|规划|安排)|生成旅行简报|确认生成|开始生成|生成攻略", question):
        p["_generate"] = "yes"
    elif question == "继续调整":
        p.pop("_generate", None)


def checkpoint(p, question):
    """Return one prompt or None when the user has authorised generation."""
    update_confirmation(p, question)
    if question == "继续调整":
        return "想调整哪项安排？", []
    if not p.get("city") and p.get("choices"):
        return destination_prompt(p)
    for key, prompt, choices in (
        ("city", "这次想去哪里？", []),
        ("days", "这次想玩几天？", ["两天", "三天", "五天"]),
        ("date", "哪天出发？也可以选择灵活时间。", ["明天", "本周末", "日期待定"]),
        ("origin", "从哪里出发？", ["当地出发"]),
        ("people", "一共几人同行？", ["1人", "2人", "3人"]),
        ("budget", "这次旅行的预算是多少？", ["人均1000元", "不限预算"]),
    ):
        if not p.get(key):
            return prompt, choices
    if p.get("_generate") or p.get("_editing"):
        return None
    budget = "预算不限" if p["budget"] == "不限" else p.get("basis", "总计")+" ¥"+p["budget"]
    details = [p["origin"]+"出发", p["people"]+" 人", budget, p.get("company"), p.get("pace"),
               "自驾" if p.get("drive") == "是" else "不自驾" if p.get("drive") == "否" else "", p.get("likes")]
    when = "灵活时间" if p["date"] == "待定" else p["date"]
    return (f"{p['city']} · {p['days']} 天 · {when}\n"+" · ".join(filter(None, details)),
            ["生成旅行简报", "继续调整"])


def edit_day(q):
    found = re.search(r"第\s*([一二三四五六七八九十]|10|[1-9])\s*天", q)
    if found:
        return int(found[1]) if found[1].isdigit() else "零一二三四五六七八九十".index(found[1])


def merge_day(previous, trip, day):
    """Keep unchanged days and remap their source indexes to the new bibliography."""
    if not day or any(previous.params.get(k) != trip.params.get(k)
                      for k in ("city", "origin", "date", "days", "people")):
        return trip
    if not any(i.day == day for i in trip.items):
        raise ValueError("Missing replacement day")
    links = []
    def copy(row, owner):
        if row.source is None:
            return row
        link = owner.links[row.source]
        if link not in links:
            links.append(link)
        return row.model_copy(update={"source": links.index(link)})
    rows = [copy(i, previous) for i in previous.items if i.day != day]
    rows.extend(copy(i, trip) for i in trip.items if i.day == day)
    trip.items = sorted(rows, key=lambda item: (item.day, item.start))
    revised_weather = trip.weather
    trip.weather = [copy(w, previous) for w in previous.weather if w.day != day]
    trip.weather.extend(copy(w, trip) for w in revised_weather if w.day == day)
    trip.links = links
    trip.summary = f"{trip.params['city']} · {trip.params['days']} 天"
    return trip


def bounds(prices):
    amounts = sorted({math.ceil(x) for x in prices if 0 < x <= 1000000})
    if not amounts:
        return ""
    return f"约 ¥{amounts[0]:,}–{amounts[-1]:,}" if len(amounts)>1 else f"参考 ¥{amounts[0]:,}"


async def flexible(client, body, p, today, items):
    # Sample comparable listings on the same dates. Never set the user's actual date.
    days, people = int(p["days"]), int(p["people"])
    dates = [(today+timedelta(days=7+i)).isoformat() for i in range(days)]
    results = await Tools(client, body.trace_id).collect(
        p, dates, timeout=max(0, body.deadline_at/1000-time.time()-1))
    links = []
    def source(result):
        if result.link not in links:
            links.append(result.link)
        return links.index(result.link)
    center = CITIES[p["city"]][::-1]
    for key, label, day, start, end in (("out","去程",1,"07:00","08:00"),
                                        ("back","返程",days,"19:00","20:00"),
                                        ("hotel","住宿",1,"17:00","18:00")):
        result = results.get(key)
        if not result or not result.link or not result.data:
            continue
        rows = sorted(result.data, key=lambda row: row.price)
        if key == "hotel":
            center = rows[0].point
            title = f"住宿 · {rows[0].name} 等"
            price = bounds(h.price for h in rows)
            unit = f"{days-1} 晚含税"
        else:
            title = label+" · "+("飞机" if rows[0].air else "高铁")
            price = bounds(r.price*people for r in rows if r.air == rows[0].air)
            unit = f"{people} 人"
        if price:
            items.append(TripItem(day=day,start=start,end=end,title=title,source=source(result),
                                  detail=f"{unit} · {price} · 样本 {dates[day-1]}"))
    sights = results.get("sights")
    if sights and sights.link and sights.data:
        places = {place.name:place for place in sights.data.places}
        previous = {}
        for item in items:
            place = places.get(item.title)
            if place:
                item.source = source(sights)
                item.point = place.point
                if place.price is not None:
                    item.cost = place.price*people
                base = previous.get(item.day, center)
                item.detail = ("距上一站" if item.day in previous else "距住宿区域" if center!=CITIES[p["city"]][::-1] else "距市中心")
                item.detail += f"直线约 {distance(base,place.point):.1f} 公里"
                previous[item.day] = place.point
    items.sort(key=lambda item:(item.day,item.start))
    return links
