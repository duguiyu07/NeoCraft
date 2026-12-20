"""Read-only travel tools. Only parse public data blocks, never execute page scripts."""
import json
import math
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from urllib.parse import urlencode

DESTINATIONS = json.loads(Path(__file__).with_name("destinations.json").read_text("utf-8"))
CITIES = json.loads(Path(__file__).with_name("cities.json").read_text("utf-8"))
# Known Trip.com city IDs allow room lookup even if the sight listing is unavailable.
HOTEL_IDS = {
    "北京":1, "上海":2, "天津":3, "重庆":4, "哈尔滨":5, "大连":6, "青岛":7, "西安":10, "南京":12,
    "苏州":14, "杭州":17, "厦门":25, "成都":28, "深圳":30, "广州":32, "昆明":34, "贵阳":38,
    "乌鲁木齐":39, "拉萨":41, "三亚":43, "银川":99, "兰州":100, "呼和浩特":103, "太原":105,
    "西宁":124, "济南":144, "长春":158, "长沙":206, "福州":258, "合肥":278, "景德镇":305,
    "南昌":376, "南宁":380, "石家庄":428, "沈阳":451, "武汉":477, "郑州":559,
}
CLOCK = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d")


@dataclass(frozen=True)
class Ride:
    code: str
    name: str
    start: str
    end: str
    price: float
    air: bool


@dataclass(frozen=True)
class Place:
    name: str
    point: tuple[float, float]  # BD09, latitude first for Baidu Maps
    price: int | None
    note: str
    page: str = ""


@dataclass(frozen=True)
class Sights:
    city_id: int
    places: tuple[Place, ...]


@dataclass(frozen=True)
class Weather:
    text: str
    wet: bool


def distance(a, b):
    lat, lon = a
    y, x = b
    return 111.2 * math.hypot(lat-y, (lon-x)*math.cos(math.radians((lat+y)/2)))


def label(value, limit=54):
    if not isinstance(value, str) or not 0 < len(value.strip()) <= limit or not value.isprintable():
        raise ValueError("invalid name")
    if re.search(r"[<>¥￥]|https?:|[0-9]元", value):
        raise ValueError("unexpected markup")
    return value.strip()


def block(page, element):
    match = re.search(r'<script\b[^>]*\bid="' + element + r'"[^>]*>', page)
    if not match:
        raise ValueError("missing data block")
    return json.JSONDecoder().raw_decode(page[match.end():].lstrip())[0]


def ride_url(a, b, when, air):
    first, second = DESTINATIONS[a], DESTINATIONS[b]
    if air:
        origin, dest = first[1], second[1]
    else:
        origin, dest = (x[0].rstrip("0123456789") for x in (first, second))
    return f"https://m.ly.com/travel/{'flight' if air else 'train'}/{origin}-{dest}?date={when}"


def rides(page, a, b, when, air, people):
    # Nuxt stores values by index. Resolve only the whitelisted list and its direct fields.
    values = block(page, "__NUXT_DATA__")

    def value(index):
        if type(index) is not int or index < 0:
            raise ValueError("invalid index")
        return values[index]

    def fields(index):
        return {k: value(v) for k, v in value(index).items() if type(v) is int and v >= 0}

    data = value(value(value(value(1)["data"])[1])["flight-list" if air else "train-list"])
    keys = ("departureCity", "arrivalCity", "date") if air else ("depCityName", "arrCityName", "depDate")
    if tuple(value(data[k]) for k in keys) != (a, b, when):
        raise ValueError("route mismatch")
    result = []
    for idx in value(data["flights" if air else "trains"])[:1000]:
        try:
            row = fields(idx)
            start, end = row["departTime"], row["arriveTime"]
            if not CLOCK.fullmatch(start) or not CLOCK.fullmatch(end) or start >= end:
                continue
            if air:
                if (row["departDate"] != when or row["arriveDate"] != when or row["stops"] != 0
                        or row["isShared"] or row["crossDay"]):
                    continue
                code, price = row["flightNo"], row["minPrice"]
                if not re.fullmatch(r"[A-Z0-9]{2}\d{3,4}", code):
                    continue
                name = (f'{row["airline"]} {code} · {row["depAirportName"]}{row.get("depTerminal","")}'
                        f' → {row["arrAirportName"]}{row.get("arrTerminal","")}')
            else:
                if row["arrivalDays"] != 0 or not re.fullmatch(r"[GDC]\d{1,5}", row["trainCode"]):
                    continue
                code = row["trainCode"]
                seat = next((s for s in map(fields, row["seats"]) if s["seatName"] == "二等座"
                             and int(s["num"]) >= people), None)
                if not seat:
                    continue
                price = seat["price"]
                name = f'{code} 二等座 · {row["fromStation"]} → {row["toStation"]}'
            if type(price) in (int, float) and 0 < price <= 100000 and price * people <= 1000000:
                result.append(Ride(code, label(name), start, end, price, air))
        except (KeyError, TypeError, ValueError, IndexError, AttributeError):
            continue
    return tuple(result)


def point(coord):
    if coord.get("gcoordType", coord.get("coordinateType")) != "BD09":
        raise ValueError("wrong coordinates")
    x, y = float(coord["latitude"]), float(coord["longitude"])
    if not (-90 < x < 90 and -180 < y < 180):
        raise ValueError("bad coordinates")
    return x, y


def sights(page, city):
    data = block(page, "__NEXT_DATA__")["props"]["pageProps"]["initialState"]["listInitData"]
    if data["districtName"] != city or not 0 < int(data["geoCityId"]) < 10000000:
        raise ValueError("wrong destination")
    places = {}
    for item in data["attractionList"][:30]:
        try:
            card = item["card"]
            name = label(card["poiName"], 38)
            pos = point(card["coordinate"])
            if card.get("isAdvertisement") or distance(CITIES[city][::-1], pos) > 65:
                continue
            tag = card.get("priceTypeDesc") or ""
            price = card.get("price") or card.get("marketPrice")
            if tag in ("免费", "免费预约"):
                price = 0
            elif tag not in ("门票", "门市价") or type(price) is not int or not 0 < price <= 5000:
                price = None
            path = card.get("detailUrl", "").split("?")[0]
            if not re.fullmatch(r"https://you\.ctrip\.com/sight/[a-z]+\d+/\d+\.html", path):
                path = ""
            places[name] = Place(name, pos, price, tag if price is not None else "", path)
        except (KeyError, ValueError, TypeError, AttributeError):
            continue
    city_id = int(data["geoCityId"])
    if city_id != HOTEL_IDS.get(city, city_id):
        raise ValueError("city ID mismatch")
    return Sights(city_id, tuple(places.values()))


def hotel_url(city_id, start, end, adults):
    return "https://hk.trip.com/hotels/list?" + urlencode(dict(
        city=city_id, checkin=start, checkout=end, adult=adults, curr="CNY"))


def embedded(page, key):
    # Two JSON layers in the public server-rendered list. Decode strings, never eval.
    marker = '\\"' + key + '\\":'
    start = page.index(marker) + len(marker)
    unpacked = json.JSONDecoder().raw_decode('"' + page[start:])[0]
    return json.JSONDecoder().raw_decode(unpacked.lstrip())[0]


def hotels(page, city_id, start, end, adults):
    query = embedded(page, "commonQuery")
    info = query["checkInfoModel"]
    if (query["destinationModel"]["cityId"] != city_id or info["checkInDate"] != start
            or info["checkOutDate"] != end or info["roomNumber"] != 1
            or not any(f.get("filterId") == "29|1" and f.get("filterValue") == f"1|{adults}"
                       for f in query["filterItems"])):
        raise ValueError("hotel request mismatch")
    nights = (date.fromisoformat(end) - date.fromisoformat(start)).days
    result = []
    for row in embedded(page, "hotelList")[:30]:
        try:
            hotel, room = row["hotelInfo"], row["roomInfo"][0]
            position = hotel["positionInfo"]
            dates, price = room["statusInfo"], room["priceInfo"]
            if (position["cityId"] != city_id or dates["checkIn"] != start.replace("-", "")
                    or dates["checkOut"] != end.replace("-", "") or price["currency"] != "CNY"
                    or price.get("isHiddenPrice") or room["guestInfo"]["adultCount"] < adults
                    or room["summary"].get("isHourRoom")):
                continue
            match = re.fullmatch(r"總額：CNY([\d,]+)\s+1間 x " + str(nights) + r"晚（連稅及附加費）",
                                 price["priceExplanation"])
            if nights == 1 and not match:
                match = re.fullmatch(r"總額（連稅及附加費）：CNY([\d,]+)", price["priceExplanation"])
            if not match:
                continue
            total = int(match[1].replace(",", ""))
            coord = next(c for c in position["mapCoordinate"] if c.get("gcoordType") == "BD09")
            if 0 < total <= 1000000:
                result.append(Place(label(hotel["nameInfo"]["name"]), point(coord), total,
                                    f"1 间 · {adults} 位成人 · {nights} 晚含税总价"))
        except (KeyError, ValueError, TypeError, IndexError, StopIteration, AttributeError):
            continue
    return tuple(result)


def forecast_url(city):
    lng, lat = CITIES[city]
    return "https://api.open-meteo.com/v1/forecast?" + urlencode(dict(
        latitude=lat, longitude=lng, timezone="Asia/Shanghai", forecast_days=16,
        daily="temperature_2m_min,temperature_2m_max,precipitation_probability_max,weather_code"))


def forecast(page, city):
    data = json.loads(page)
    if distance(CITIES[city][::-1], (data["latitude"], data["longitude"])) > 60:
        raise ValueError("wrong location")
    daily = data["daily"]
    result = {}
    for i, day in enumerate(daily["time"][:16]):
        lo, hi, rain, code = (daily[k][i] for k in ("temperature_2m_min", "temperature_2m_max",
                                                   "precipitation_probability_max", "weather_code"))
        if None in (lo, hi, rain, code) or not (-90 <= lo <= hi <= 65 and 0 <= rain <= 100):
            continue
        sky = ("雷雨" if code >= 95 else "雪" if 71 <= code <= 77 or code in (85, 86)
               else "雨" if code >= 51 else "雾" if code >= 45 else "多云" if code > 0 else "晴")
        result[day] = Weather(f"{sky} · {round(lo)}～{round(hi)}℃ · 降水概率 {rain}%", rain >= 60 or code >= 51)
    return result


def date_matches(rule, day):
    if rule == "全年":
        return True
    for entry in rule.split("、"):
        entry = entry.partition("(")[2].rstrip(")") if "(" in entry else entry
        match = re.fullmatch(r"(?:(每|\d{4})年)?(\d+)月(\d+)日(?:-(?:(次|\d{4})年)?(\d+)月(\d+)日)?", entry)
        if not match:
            continue
        year, month, start, until, last, end = match.groups()
        if year and year.isdigit():
            lo = date(int(year), int(month), int(start))
            hi = date(int(until or year), int(last or month), int(end or start))
            if lo <= day <= hi:
                return True
        else:
            lo, hi = (int(month), int(start)), (int(last or month), int(end or start))
            current = (day.month, day.day)
            if lo <= current <= hi or (hi < lo and (current >= lo or current <= hi)):
                return True
    return False


def open_windows(rules, day):
    """None is unknown. Empty tuple is an explicit closure. Dated exceptions take priority."""
    weekday = "一二三四五六日"
    for rule in sorted(rules, key=lambda r: r.get("ruleTypeDesc")!="特殊营业时间"):
        if not date_matches(rule["dateDesc"], day):
            continue
        for part in rule["openWeekRuleInfo"]:
            week = part.get("weekTime")
            if week:
                match = re.fullmatch(r"周([一二三四五六日])(?:[–-]周([一二三四五六日]))?", week)
                if not match or not weekday.index(match[1]) <= day.weekday() <= weekday.index(match[2] or match[1]):
                    continue
            desc = part["weekDesc"]
            if desc == "不开放":
                return ()
            if desc in ("全天开放", "24小时开放"):
                return (("00:00","23:59","23:59"),)
            windows = []
            for span in desc.split(";"):
                hours = re.match(r"(\d\d:\d\d)-(\d\d:\d\d)开放", span)
                if hours and all(CLOCK.fullmatch(t) for t in hours.groups()):
                    last = re.findall(r"(\d\d:\d\d)停止(?:入园|售票|入馆)", span)
                    windows.append((hours[1], hours[2], min([hours[2], *last])))
            if windows:
                return tuple(windows)
    return None


def opening(page, name, dates):
    poi = block(page, "__NEXT_DATA__")["props"]["pageProps"]["initialState"]["poiDetail"]
    if poi["poiName"] != name:
        raise ValueError("wrong venue")
    rules = poi["openInfo"]["openDateRuleInfo"]
    return {d: open_windows(rules, date.fromisoformat(d)) for d in dates}
