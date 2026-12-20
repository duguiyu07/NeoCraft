"""Offline fixtures for GUIDE_MODEL_MODE=mock. Never used to interpret live requests."""
import re
from datetime import date, timedelta

from .contracts import TripItem
from .brief import checkpoint, destination_prompt
from .slots import CALENDAR, CITY, apply_explicit, asked, normalize_city, normalize_origin

DELEGATE = re.compile(r"(?:你)?帮我选|你来定|你决定|随便安排|^随便[吧。！!]*$|全都可以")


def parse(params, query, today, last_question=""):
    last_question = last_question or params.get("lastQuestion", "")
    p = apply_explicit(params, query, last_question, today)
    p.pop("lastQuestion", None)
    if p.get("city"):
        p["city"] = normalize_city(p["city"])
    if p.get("origin"):
        p["origin"] = normalize_origin(p["origin"])
    if p.get("city") and p["city"] == p.get("origin"):
        p["origin"] = "当地"
    when = CALENDAR.search(query)
    if when:
        try:
            start = date(int(when[1] or today.year), int(when[2]), int(when[3]))
            if not when[1] and start < today:
                start = start.replace(year=today.year+1)
            p["date"] = start.isoformat() if start >= today else ""
        except ValueError:
            p["date"] = ""
    elif "周末" in query:
        p["date"] = (today+timedelta(days=5-today.weekday()+(7 if "下周末" in query or today.weekday()==6 else 0))).isoformat()
    elif weekday := re.search(r"(?<!一)(下|本|这)?(?:周|星期)([一二三四五六日天])",query):
        target="一二三四五六日".index(weekday[2].replace("天","日"))
        offset=target-today.weekday()
        p["date"]=(today+timedelta(days=offset+7 if weekday[1]=="下" or offset<0 else offset)).isoformat()
    elif "后天" in query:
        p["date"]=(today+timedelta(days=3 if "大后天" in query else 2)).isoformat()
    elif "明天" in query or "今天" in query:
        p["date"] = (today+timedelta(days=int("明天" in query))).isoformat()
    if DELEGATE.search(query) or (asked("days", last_question) and query in ("都可以", "几天都行")):
        defaults = {"days":"2", "date":"待定", "budget":"不限", "origin":"当地", "people":"1"}
        for key, value in defaults.items():
            if not p.get("_interactive") or not last_question or asked(key, last_question) or "随便安排" in query:
                p.setdefault(key, value)
    if "transport" in p and p["transport"] != params.get("transport"):
        mode = "不坐飞机" if re.search("不坐飞机|不要坐飞机|不乘飞机", query) else p["transport"]
        prior = [t for t in p.get("likes","").split("、") if t and t not in ("不坐飞机","高铁","飞机")]
        if mode in ("不坐飞机", "高铁", "飞机"):
            prior.append(mode)
            # The offline parser represents these preferences in likes.
            p.pop("transport")
        if prior:
            p["likes"] = "、".join(prior)
        else:
            p.pop("likes", None)
    for topic in ("亲子", "徒步", "美食", "茶文化", "陶瓷", "博物馆", "无障碍", "慢游", "历史", "自然", "购物", "摄影", "艺术"):
        if topic in query:
            p["likes"] = "、".join(dict.fromkeys([*filter(None,p.get("likes","").split("、")), topic]))
    return p


def fallback(p, themes):
    city = p["city"]
    items = []
    for d in range(1, int(p["days"])+1):
        theme = themes[(d-1)%len(themes)] if themes else p.get("likes", "本地文化")
        def add(start, end, title):
            items.append(TripItem(day=d, start=start, end=end, title=title))
        if d==1 and p["origin"]!="当地":
            add("08:00","11:00",p["origin"]+" → "+city+" · 去程")
        else:
            add("09:00","11:00",city+" · "+theme+"主题探访")
        add("13:30","16:00",city+" · "+theme+"体验与街区散步")
        if d<int(p["days"]):
            add("18:00","19:00",city+" · 入住市区酒店")
        elif p["origin"]!="当地":
            add("17:00","20:00",city+" → "+p["origin"]+" · 返程")
    return items


def simulate(body, q, today, reply):
    params = body.trip.params
    prior = {}
    last_question = ""
    if params.get("_interactive") and not params.get("_started"):
        for message in body.messages[:-1]:
            if message.role == "assistant":
                last_question = message.content
            else:
                prior = parse(prior, message.content, today, last_question)
                last_question = ""
        prior["_started"] = "1"
    prior.update(params)
    if prior.get("city"):
        prior.pop("choices", None)
    if params.get("budget") == "不限":
        prior.pop("basis", None)
        prior.pop("strength", None)
    last_question = params.get("lastQuestion") or last_question
    p = parse(prior, q, today, last_question)

    def respond(status, text, *args):
        if status == "waiting":
            p["lastQuestion"] = text
        return reply(p, status, text, *args)

    references = body.context.sources if body.context else []
    ideas = list(dict.fromkeys([city for source in references for city in CITY.findall(source.place+source.title)]
                               +["杭州","景德镇","苏州"]))
    if (DELEGATE.search(q) and (not last_question or asked("city", last_question))
            or asked("city", last_question) and q == "都可以"):
        choices = CITY.findall(p.get("choices", ""))
        p.setdefault("city", (choices or ideas)[0])
        p.pop("choices", None)
    if prompt := destination_prompt(p):
        return respond("waiting", *prompt)
    if p.get("_interactive"):
        if (p.get("_editing") and not re.search("继续规划|重新核实|生成旅行简报|直接|确认生成|开始生成", q)
                and (re.search("怎么|如何|是否|还有|能不能|可以吗|建议|比如|有什么|考虑|不要修改", q)
                     or not re.search("修改|改成|换|调整|重新|增加|删除|取消|去掉|安排|减少|改为|改到|撤回|按这些条件规划旅行", q)
                     and p == {k:v for k,v in prior.items() if k != "lastQuestion"})):
            p = dict(prior)
            return respond("waiting","可以保留原路线，选一个时段安排附近的街区或博物馆。想调整哪一天？")
        if check := checkpoint(p, q):
            return respond("waiting", *check)
    if not p.get("city"):
        return respond("waiting","想去哪里？首版支持站内收录的城市。可以选一个方向，或告诉我出发地、想去的城市和天数。也可以说「你帮我选」。",
                     ["去"+city for city in ideas[:3]])
    if not 1<=int(p.get("days","0"))<=10:
        return respond("waiting","这次在"+p["city"]+"想玩几天？我可以安排 1 到 10 天。",["一天","两天","三天"])
    if not p.get("date") or (p["date"]!="待定" and p["date"]<today.isoformat()):
        return respond("waiting","准备哪天出发？也可以先按第几天安排行程。",["本周末","明天","日期待定"])
    if not p.get("origin"):
        return respond("waiting","从哪个城市出发？可以说「从上海出发」，或只规划当地活动。",["当地出发","你帮我选"])
    if not p.get("budget"):
        return respond("waiting","有预算上限吗？可以一并告诉我同行人数，默认按一人安排。",["人均1000元","人均2000元","不限预算"])
    p.setdefault("people","1")
    if not 1<=int(p["people"])<=99:
        return respond("waiting","请确认人数。",["1人","2人","3人"])
    city, days = p["city"],int(p["days"])
    selected = [s for s in references if city in s.place+s.title]
    themes = [s.title[:36] for s in selected]
    if p.get("_editing"):
        theme = re.search(r"(?:换成|改为|改成|增加|安排)(.{1,28})",q)
        if theme:
            themes = [theme[1]]
    return respond("draft","先按天安排行程。选定出发日期后可以查询交通和住宿。" if p["date"]=="待定"
                     else "当前为离线演示，未查询报价。",["本周末","明天","结束规划"],
                     f"{city} · {days} 天 · {p['date']}",fallback(p,themes))
