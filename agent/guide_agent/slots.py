"""Explicit travel conditions shared by offline parsing and live decision validation."""
import re
from datetime import date, timedelta

from .travel_sources import CITIES

CITY = re.compile("|".join(map(re.escape, sorted(CITIES, key=len, reverse=True))))
DIGITS = "零一二三四五六七八九"
NUMBER = r"[\d零一二两俩三四五六七八九十百千万]"
COUNT = rf"(?<![第周星期月{NUMBER[1:-1]}])({NUMBER}{{1,4}})\s*"
NON_TOTAL = re.compile(rf"(?:第\s*{NUMBER}+|[一二两三四五六七八九]{{2}})\s*(?:个)?[天日晚]")
CALENDAR = re.compile(r"(?<!\d)(?:(20\d\d)[年/-])?(\d{1,2})[月/-](\d{1,2})(?!\d)(?:日|号)?")
SPAN = re.compile(r"\s*(?:到|至|~|—|-)\s*(?:(20\d\d)[年/-])?(?:(\d{1,2})[月/-])?(\d{1,2})(?:日|号)?(?!\d|天|人)")
QUESTIONS = {
    "origin": r"出发地|起点|从哪.{0,6}(?:出发|走|来)|哪[个座]城市出发|哪里出发",
    "city": r"目的地|去哪|想去什么地方|哪[座个]城市(?!出发)|哪一站|哪儿玩",
    "days": r"几天|几日|天数|多少天|玩多久|待多久",
    "date": r"哪天|日期|出发时间|什么时候|几月|几号|哪一天",
    "people": r"几人|几位|人数|几个人|多少人|多少位|同行",
    "budget": r"预算|人均多少|多少钱|费用上限|花费多少",
}
FIELDS = {
    "origin": "出发地|起点", "city": "目的地|城市", "days": "天数|时长",
    "date": "日期|出发时间|时间", "people": "人数|同行人数", "budget": "预算|费用",
    "transport": "交通方式|交通", "drive": "自驾", "company": "同行伙伴|同伴",
    "lodging": "住宿|酒店", "likes": "偏好|兴趣", "pace": "节奏",
}
RESET = re.compile(r"全部重设|重新开始|重置全部|^(?:重设|重置)$")
ACTIVITY = re.compile(r"博物馆|美术馆|景点|景区|公园|古镇|海边|寺庙|美食|小吃|看看|逛逛|特产|[寺塔馆](?:和|、|$)")


def compact(text):
    return re.sub(r"\s+", "", text).strip("，,。.!！?？；;~～")


def asked(key, question):
    return " · " not in question and bool(re.search(QUESTIONS[key], question))


def normalize_city(name: str) -> str:
    name = name.strip()
    base = name.removesuffix("市").strip()
    return base if base in CITIES else name


def normalize_origin(name: str) -> str:
    if re.fullmatch(r"(?:就在)?(?:当地|本地|原地)(?:出发)?", name.strip()):
        return "当地"
    return normalize_city(name)


def extract_locations(text: str, prior: dict, last_question: str = ""):
    """Return origin, supported destinations and an unresolved destination description."""
    text = compact(text)
    text = re.sub(rf"(?:不(?:想|要)?去|不从|不是|取消|除了)(?:去|从)?(?:{CITY.pattern})市?(?:出发)?"
                  rf"|(?:{CITY.pattern})市?(?:不去了?|取消)", "，", text)
    origin = None
    if re.fullmatch(rf"({CITY.pattern})市?(?:吧|啊|呀)?", text) and asked("origin", last_question):
        return CITY.match(text)[0], [], ""
    if (re.search(r"(?:当地|本地|原地)出发|就在(?:当地|本地)|不用查交通", text)
            or asked("origin", last_question) and text in ("当地", "本地", "原地")):
        origin = "当地"
    # Remove the origin before looking for targets, including compact routes like A飞往B.
    route = re.search(rf"(?:从|(?:出发地|起点)(?:改成|改为|换成|设为|改到)?[为是：:]*|我在)({CITY.pattern})市?(?:出发)?"
                      rf"|({CITY.pattern})市?(?:出发|(?=(?:坐|乘|搭乘)?(?:飞机|高铁|动车)?(?:到|去|飞|前往|→)))", text)
    if route:
        origin = route[1] or route[2]
        text = text[:route.start()] + "，" + text[route.end():]
    targets = list(dict.fromkeys(CITY.findall(text)))
    multi = re.search(r"[两二三四五六七八九十多\d]城", text)
    # Only treat a list as geographic if it contains a destination or is itself a city answer.
    listing = re.search(r"[\u4e00-\u9fff]{2,10}(?:(?:、|以及|和)[\u4e00-\u9fff]{2,10})+", text)
    sightseeing = len(targets) == 1 and re.search(re.escape(targets[0]) + r"市?[的看逛玩]", text)
    if not multi and not sightseeing and not ACTIVITY.search(text):
        multi = re.search(r"都(?:想)?去|全都要", text)
    if listing and not sightseeing and (CITY.search(listing[0]) or asked("city", last_question)):
        if not ACTIVITY.search(listing[0]) and not re.search(rf"喜欢|交通|飞机|高铁|住宿|预算|出发|{NUMBER}[天晚日]", listing[0]):
            multi = listing
    if len(targets) > 1 or multi:
        label = listing[0] if listing and multi is listing else "、".join(targets)
        return origin, targets, label[:60] or prior.get("choices") or prior.get("city") or "多个城市"
    if not targets and (not prior.get("city") or asked("city", last_question)
                        or re.search(r"改去|换去|换成|目的地|飞往", text)):
        # Unknown names are for clarification only. They can never be used as tool keys.
        place = re.search(r"(?:想去|去(?!掉)|前往|换成|目的地[是为：:]*|飞往|(?:^|，)到)"
                          r"([\u4e00-\u9fffA-Za-z]{2,16}?)(?=旅行|旅游|自由行|游玩|玩|的|出游|[，,。；;、\d]|$)", text)
        if not place and (asked("city", last_question) or not prior.get("city")):
            place = re.fullmatch(r"([\u4e00-\u9fffA-Za-z]{2,10}?)(?:旅行|旅游|自由行|游玩|行程|吧)"
                                 r"|([\u4e00-\u9fff]{1,7}(?:国|省|州|市|岛|地区))", text)
        if not place and asked("city", last_question) and not origin and not prior.get("choices"):
            place = re.fullmatch(r"([\u4e00-\u9fffA-Za-z]{2,8})", text)
        if place:
            name = place[1] or place[2]
            if (not ACTIVITY.search(name) and not NON_TOTAL.search(name)
                    and not re.search(r"哪里|哪儿|帮我|规划|安排|生成|继续|调整|日期|时间|预算|修改|取消|直接|当地|待定|想去|推荐|撤回"
                              r"|都可以|随便|不限|无限制|你来|你选|你定|你决定|重设|重新|出发|飞机|高铁|动车|自驾|周末", name)
                    and extract_days(name) is None and extract_people(name) is None):
                return origin, [], name
    return origin, targets, ""


def parse_cn_number(token: str) -> int | None:
    token = token.strip().replace("两", "二").replace("俩", "二")
    if re.fullmatch(r"[一二三四五六七八九]{2}", token):
        return None
    if not re.fullmatch(rf"{NUMBER}{{1,16}}", token):
        return None
    token = token.translate(str.maketrans(DIGITS, "0123456789"))
    total = section = 0
    digits = ""
    previous = 1
    for char in token:
        if char.isdigit():
            digits += char
            continue
        unit = {"十":10, "百":100, "千":1000, "万":10000}[char]
        if unit == 10000:
            if total or not (digits or section):
                return None
            total = (section + int(digits or 0)) * unit
            section = 0
        else:
            if (previous != 1 and unit >= previous) or (not digits and unit != 10):
                return None
            section += int(digits or 1) * unit
        digits, previous = "", unit
    # A trailing single digit abbreviates the next lower unit (一万五 vs 一万零五).
    value = total + section + int(digits or 0) * (previous // 10 if previous > 10 and len(digits)==1 else 1)
    return value if value <= 999999 else None


def short_number(key, text, question):
    if asked(key, question):
        return parse_cn_number(compact(text).removesuffix("吧"))


def extract_days(text: str, last_question: str = "", *, today=None, weekend=True) -> int | None:
    when = CALENDAR.search(text)
    if when and (span := SPAN.match(text[when.end():])):
        try:
            start = date(int(when[1] or (today or date.today()).year), int(when[2]), int(when[3]))
            if today and not when[1] and start < today:
                start = start.replace(year=start.year+1)
            month = int(span[2] or start.month)
            end = date(int(span[1] or start.year + (month < start.month)), month, int(span[3]))
            return (end-start).days+1
        except ValueError:
            return None
    text = re.sub(r"第\s+", "第", CALENDAR.sub(" ", text))
    for unit, extra in ((r"(?:个)?[天日]", 0), ("晚", 1)):
        if found := re.search(COUNT + unit, text):
            count = parse_cn_number(found[1])
            if count is not None:
                return count + extra
    if re.search("一周|一个星期", text):
        return 7
    if weekend and "周末" in text:
        return 2
    return short_number("days", text, last_question)


def has_days_evidence(messages, prior_params: dict) -> bool:
    if prior_params.get("days"):
        return True
    question = ""
    evidence = False
    for message in messages:
        text = message.content
        if message.role == "assistant":
            question = text
            continue
        if is_field_withdraw("days", text):
            evidence = False
        if message is messages[-1]:
            question = prior_params.get("lastQuestion") or question
        if (extract_days(text, question) is not None or "半周" in text or "几天都行" in text
                or asked("days", question) and re.search(r"(?:你|系统)(?:来|帮我)?(?:定|选|决定|安排)|随便安排|都可以", text)):
            evidence = True
        question = ""
    return evidence


def extract_people(text: str, last_question: str = "") -> int | None:
    family = re.search(COUNT + rf"大({NUMBER}{{1,3}})小", text)
    if family:
        adults, children = map(parse_cn_number, family.groups())
        if adults and children:
            return adults + children
    counts = re.findall(COUNT + r"(?:(?:个|位)?(?:成人|大人|小孩|儿童|人|口(?:之家)?)|位)", text)
    if counts:
        values = [parse_cn_number(count) for count in counts]
        if None not in values:
            return sum(values) if re.search("成人|大人|儿童|小孩", text) else values[-1]
    if re.search(r"独自|单人|就我一个|独行", text):
        return 1
    if re.search(r"情侣|夫妻|夫妇|我们?俩|咱们俩", text):
        return 2
    return short_number("people", text, last_question)


def normalize_transport(value: str | None) -> str | None:
    if not value:
        return None
    if value == "自理" or re.search("交通自理|车票自理|机票自理|(?<!不)自驾|不用查交通", value):
        return "自理"
    if re.search(r"不(?:要)?(?:坐|乘)?飞机", value):
        return "高铁"
    train = re.search("高铁|动车|火车|新干线", value)
    air = re.search(r"飞机|航班|机票|飞往|飞到|^飞$|飞(?:" + CITY.pattern + ")", value)
    if train and air or compact(value) in ("都可以", "自动"):
        return "自动"
    if train:
        return "高铁"
    if air:
        return "飞机"
    return None


MONEY = rf"-?(?:\d{{1,4}}\.\d{{1,4}}万|{NUMBER}{{1,16}})"
AMOUNT = re.compile(rf"(?:预算|人均|每人|不超过|上限|总共|合计|总计|控制在|花费|费用|[¥￥])"
                    rf"(?:是|为|约|大约|大概|在|改为|改成|到|不要超过|不超过|[:：¥￥]){{0,3}}"
                    rf"({MONEY})(?!{NUMBER}|个?[人位天日月晚])"
                    rf"|(?<!{NUMBER})({MONEY})(?=元|块|人民币)"
                    rf"|(?<!{NUMBER})(-?(?:\d{{1,4}}\.\d{{1,4}}万|{NUMBER}{{1,8}}[千万]{NUMBER}{{0,5}}))")
OPEN = r"不限(?:制)?|无限制|没(?:有)?(?:硬性?)?限制|无上限|没(?:有)?上限|不设上限|不设预算|丰俭由人"
FLEX = r"无所谓|随便|都可以|看情况|没有|都行"
TBD = r"(?:暂|未|待|尚未|还?没(?:有)?|还不|先不)(?:定|确定)|灵活|随时"


def budget_amount(text, last_question=""):
    text = compact(text)
    amounts = CALENDAR.sub(" ", text)
    found = AMOUNT.search(amounts)
    if not found:
        # An open ceiling may still come with a numeric spending target.
        context = asked("budget", last_question) or re.search(r"预算|费用|花费|人均|每人|硬性?限制", text)
        for match in re.finditer(r"(?<![\d.-])([1-9]\d{2,7})(?![\d.年月日天晚人位个公里米])", amounts):
            if (context or re.search(r"(?:目标|大概|大约|控制在)$", amounts[:match.start()])
                    or amounts[match.end():].startswith("左右")):
                return int(match[1])
        return short_number("budget", text, last_question)
    token = next(t for t in found.groups() if t)
    if token.startswith("-"):
        return 0
    if "." in token:
        whole, fraction = token[:-1].split(".")
        return int(whole + fraction.ljust(4, "0"))
    return int(token) if token.isdecimal() else parse_cn_number(token)


def is_budget_unlimited(text: str, last_question: str = "") -> bool:
    text = compact(text)
    if budget_amount(text, last_question) is not None:
        return False
    return bool(re.search(rf"(?:预算|费用|花费|价格)(?:方面|上|是|为|[:：])?(?:{OPEN}|{FLEX})"
                          rf"|(?:{OPEN})(?:预算|费用|价格)|(?:没(?:有)?|无)预算(?:限制|上限|要求)"
                          rf"|(?:^|[，,。；;])(?:{OPEN})(?:$|[，,。；;])", text)
                or asked("budget", last_question) and re.fullmatch(rf"(?:{OPEN}|{FLEX})(?:吧|啊)?", text))


def is_date_tbd(text: str, last_question: str = "") -> bool:
    text = compact(text)
    return bool(re.search(rf"(?:日期|出发时间|时间)(?:是|为|[:：])?(?:{TBD})|(?:{TBD})(?:日期|出发时间|时间)"
                          r"|先按待定|随时出发", text)
                or re.fullmatch(r"待定|暂定|未定", text)
                or asked("date", last_question) and re.fullmatch(rf"(?:{TBD}|先安排(?:行程)?|都可以|都行)(?:吧)?", text))


def normalize_budget_value(value):
    if isinstance(value, str):
        value = value.strip()
        if value.lower() in ("unlimited", "none") or is_budget_unlimited(value, "预算"):
            return "不限"
        if re.fullmatch(r"-?\d{1,8}", value):
            value = int(value)
        elif (number := parse_cn_number(value)) is not None:
            value = number
    if type(value) is int and value <= 0:
        return None
    return value


def normalize_date_value(value):
    if isinstance(value, str) and is_date_tbd(value, "日期"):
        return "待定"
    return value


def is_field_withdraw(key: str, text: str) -> bool:
    text = compact(text)
    if RESET.search(text):
        return True
    if key not in FIELDS:
        return False
    if (key == "budget" and is_budget_unlimited(text)) or (key == "date" and is_date_tbd(text)):
        return False
    if key == "budget" and re.search(r"(?:不要|不需要|删掉|去掉)[^，,。；;改]*预算", text):
        return True
    return bool(re.search(rf"(?:撤回|取消|重设|重置|改一下|修改|重填|去掉|清空)(?:之前的|原来的)?(?:{FIELDS[key]})", text))


def apply_explicit(params, text, last_question="", today=None):
    """Apply explicit replacements after withdrawals, in the order of user turns."""
    p = dict(params)
    reset = RESET.search(compact(text))
    if reset:
        p.pop("_generate", None)
    for key in FIELDS:
        if is_field_withdraw(key, text):
            p.pop(key, None)
            if key == "city":
                p.pop("choices", None)
            if key == "budget":
                p.pop("basis", None)
                p.pop("strength", None)
    origin, targets, unresolved = extract_locations(text, p, last_question)
    if origin:
        p["origin"] = origin
    if unresolved:
        p.pop("city", None)
        p["choices"] = unresolved
    elif targets:
        p["city"] = targets[0]
        p.pop("choices", None)
    if (days := extract_days(text, last_question, today=today, weekend=not p.get("days"))) is not None:
        p["days"] = str(days)
    if (people := extract_people(text, last_question)) is not None:
        p["people"] = str(people)
    if (amount := budget_amount(text, last_question)) is not None:
        if 1 <= amount <= 99_999_999:
            p["budget"] = str(amount)
            p["basis"] = "人均" if re.search("人均|每人", text) else "总计"
            if re.search(r"最好|尽量|目标|左右|大约|大概|没(?:有)?硬性?限制|希望", text):
                p["strength"] = "目标"
            else:
                p.pop("strength", None)
    elif is_budget_unlimited(text, last_question):
        p["budget"] = "不限"
    if normalize_budget_value(p.get("budget")) is None:
        p.pop("budget", None)
    if p.get("budget", "不限") == "不限":
        p.pop("basis", None)
        p.pop("strength", None)
    if is_date_tbd(text, last_question):
        p["date"] = "待定"
    if not reset and (is_field_withdraw("drive", text) or "不自驾" in text):
        if "不自驾" in text:
            p["drive"] = "否"
        if params.get("drive") == "是":
            p.pop("transport", None)
        text = text.replace("自驾", "")
    elif "自驾" in text:
        p["drive"] = "是"
    if compact(text) not in ("都可以", "自理") or "交通" in last_question:
        if mode := normalize_transport(text):
            p["transport"] = mode
    return p


def explicit_date(query, today):
    """Resolve an explicit date in China local time, or None if not mentioned."""
    when = CALENDAR.search(query)
    if when:
        try:
            start = date(int(when[1] or today.year), int(when[2]), int(when[3]))
            if not when[1] and start < today:
                start = start.replace(year=today.year+1)
            return start.isoformat() if start >= today else ""
        except ValueError:
            return ""
    elif "周末" in query:
        return (today+timedelta(days=5-today.weekday()+(7 if "下周末" in query or today.weekday()==6 else 0))).isoformat()
    elif weekday := re.search(r"(?<!一)(下|本|这)?(?:周|星期)([一二三四五六日天])",query):
        target="一二三四五六日".index(weekday[2].replace("天","日"))
        offset=target-today.weekday()
        return (today+timedelta(days=offset+7 if weekday[1]=="下" or offset<0 else offset)).isoformat()
    elif "后天" in query:
        return (today+timedelta(days=3 if "大后天" in query else 2)).isoformat()
    elif "明天" in query or "今天" in query:
        return (today+timedelta(days=int("明天" in query))).isoformat()
