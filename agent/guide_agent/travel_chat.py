"""Travel is a capability of a chat turn. A lookup never returns a planning record."""
import math
import re
from datetime import date, datetime, timedelta

from .contracts import Reply, Usage
from .model import generate
from .slots import (CALENDAR, CITY, SPAN, apply_explicit, explicit_date, extract_days,
                    extract_people, parse_cn_number)
from .travel_tools import Tools, ZONE
from .trips import plan

TOOLS = {"天气": r"天气|下雨|气温|降水|下雪|会冷|带伞", "航班": r"航班|机票|飞机票",
         "火车": r"火车|高铁|动车|车次|列车|车票", "酒店": r"住宿|酒店|房价|宾馆"}
BRIEF = re.compile(r"旅行简报|旅游简报|行程|旅游攻略|旅行计划|旅游计划|规划旅行|旅游规划|旅行规划|[一二三四五六七八九十\d]+日游|安排.{0,10}(旅行|旅游|出游)")
EDIT = re.compile(r"第.{1,3}天|改成|改为|替换|取消规划|结束规划|停止规划|调整|重新核实|重新生成|换成|增加|删掉")
QUERY = re.compile(r"查|天气|下雨|气温|票价|车次|多少钱|几点|哪班|有没|价格|房价|还有票|推荐.{0,4}酒店")
TRAVEL = re.compile(r"出发|旅行|旅游|去.{1,10}玩|预算|[一二三四五六七八九十\d]+天|出游|实地出行|自由行|目的地")
FOLLOW_UP = re.compile(r"帮我选|你来定|你决定|都可以|随便安排|继续规划|继续调整|确认生成|直接生成|取消规划|停止规划|结束规划")


def answer(text):
    return Reply(text=text, outcome="lookup", usage=Usage(inputTokens=0, outputTokens=0))


def kind_of(text):
    return next((name for name, pattern in TOOLS.items() if re.search(pattern, text)), None)


def query_context(messages):
    """Only continue a lookup across its own clarification prompts."""
    q = messages[-1].content
    name = kind_of(q)
    if (BRIEF.search(q) or EDIT.search(q)) and not (
            name and QUERY.search(q) and not re.search(r"生成|规划|调整|改成|改为|替换|换成|增加|删掉", q)):
        return None, q
    if len(messages) >= 3 and messages[-2].content.startswith("查询") and "还需要" in messages[-2].content:
        pending = kind_of(messages[-2].content)
        if pending and (not name or name == pending) and (
                name or CITY.search(q) or CALENDAR.search(q) or re.search("今天|明天|后天|周|星期|出发", q)):
            name = pending
            for i in range(len(messages)-2, 0, -2):
                if not messages[i].content.startswith("查询"+name+"还需要"):
                    break
                prior = messages[i-1].content
                # A single destination may precede the answer to “where from?”.
                # Never invert a complete route supplied in a later turn.
                if ("出发地" in messages[i].content and "目的地" not in messages[i].content
                        and len(CITY.findall(q)) == 1):
                    q = q+"，"+prior
                else:
                    q = prior+"，"+q
    return name, q


async def lookup(config, client, body, name, text, today):
    places = CITY.findall(text)
    route = name in ("火车", "航班")
    params = body.trip.params
    city = places[-1] if places else params.get("city")
    origin = params.get("origin")
    if route:
        if len(places) >= 2:
            origin, city = places[:2]
            if "从"+city in text or city+"出发" in text:
                origin, city = city, origin
        elif places and ("从"+city in text or city+"出发" in text):
            origin, city = city, params.get("city")
    requested = explicit_date(text, today)
    day = requested
    ordinal = re.search(r"第([一二两三四五六七八九十\d]+)天", text)
    if day is None:
        day = params.get("date")
        if day == "待定":
            day = None
        if ordinal and not day:
            day = ""
    try:
        if day:
            start = date.fromisoformat(day)
            if ordinal and requested is None:
                start += timedelta(days=(parse_cn_number(ordinal[1]) or 1)-1)
            day = start.isoformat()
        people = 1 if name == "天气" else (
            extract_people(CALENDAR.sub(" ", text)) or int(params.get("people") or 1))
    except (ValueError, OverflowError):
        return answer("请检查查询日期和人数。")
    missing = []
    if route and (not origin or origin == "当地"):
        missing.append("出发地")
    if not city or route and city == origin:
        missing.append("目的地城市")
    if not day and (day == "" or name != "天气"):
        missing.append("有效日期")
    if missing:
        return answer(f"查询{name}还需要{'、'.join(missing)}，请补充一下。")
    day = day or today.isoformat()
    if day < today.isoformat() or not 1 <= people <= 99:
        return answer("请检查查询日期和人数。")
    if config.mode == "mock":
        return answer(f"{city} · {day} 的{name}查询处于离线演示模式，暂时无法核实实时信息。")
    tools = Tools(client, body.trace_id)
    lines = []
    if name == "天气":
        result = await tools.weather(city, day)
        if result.data and day in result.data:
            lines.append(result.data[day].text)
    elif route:
        result = await tools.ride(origin, city, day, people, name == "航班")
        for ride in (result.data or ())[:4]:
            lines.append(f"{ride.name} {ride.start}–{ride.end}，每人 ¥{math.ceil(ride.price)} 起")
    else:
        count = re.search(r"([一二两三四五六七八九十\d]+)晚", text)
        if (when := CALENDAR.search(text)) and SPAN.match(text[when.end():]):
            nights = (extract_days(text, today=today) or 1)-1
        else:
            nights = parse_cn_number(count[1]) if count else 1
        if not nights or not 1 <= nights <= 30:
            return answer("请提供 1 到 30 晚的住宿时长。")
        try:
            end = (date.fromisoformat(day)+timedelta(days=nights)).isoformat()
        except OverflowError:
            return answer("请检查住宿日期。")
        result = await tools.room(city, day, end, people)
        for room in (result.data or ())[:4]:
            lines.append(f"{room.name} · {room.note} ¥{room.price}")
    if not lines:
        return answer(f"暂时没有查到可核实的{city} {day} {name}信息，请换个日期或稍后再试。")
    return answer(f"{city} · {day}\n" + "\n".join(lines) + "\n来源：" + result.link.title)


def planning_turn(q, params, today):
    if BRIEF.search(q) or FOLLOW_UP.search(q) or TRAVEL.search(q):
        return True
    if re.search("生成|做|修改|写|调整", q) and ("简报" in q or "攻略" in q):
        return True
    if params.get("_editing") and EDIT.search(q):
        return True
    # A pending question must not force later, unrelated messages into the planner.
    prompt = params.get("lastQuestion")
    if not prompt:
        return bool(CITY.fullmatch(q))
    return (bool(CITY.search(q)) or explicit_date(q, today) is not None
            or bool(re.search(r"我想去|喜欢|倾向|偏好|想看|我选|自驾|高铁|飞机|随便|待定|人均|不限", q))
            or apply_explicit(params, q, prompt, today) != params)


async def travel_chat(config, client, body):
    q = body.messages[-1].content
    name, text = query_context(body.messages)
    params = body.trip.params
    today = datetime.now(ZONE).date()
    # “Prefer trains” is a condition, “check the train” is a standalone lookup.
    preference = re.search(r"出发.{0,18}玩|去.{1,10}玩|交通自理|不坐|喜欢|偏好|优先", text)
    if name and (QUERY.search(text) or not preference):
        return await lookup(config, client, body, name, text, today)
    if name or planning_turn(q, params, today):
        return await plan(config, client, body)
    return await generate(config, client, body.messages, body.reading, body.budget, body.context)
