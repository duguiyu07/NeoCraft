"""Bounded, read-only tool execution. Cache public facts only, never chat, IDs or HTML."""
import asyncio
import logging
import os
import time
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import partial
from urllib.parse import urlsplit
from weakref import WeakKeyDictionary

import httpx

from .contracts import TripLink
from .travel_sources import (CITIES, DESTINATIONS, HOTEL_IDS, distance, forecast, forecast_url,
                             hotel_url, hotels, opening, ride_url, rides, sights)

ZONE = timezone(timedelta(hours=8))
log = logging.getLogger("uvicorn.error")
_pools = WeakKeyDictionary()


@dataclass(frozen=True)
class Result:
    data: object = None
    link: TripLink | None = None
    state: str = "empty"


class Pool:
    """One pool per long-lived agent client. Host cooldowns and quotas are per worker."""

    def __init__(self):
        self.cache = OrderedDict()
        self.locks = [asyncio.Lock() for _ in range(32)]
        self.slots = asyncio.Semaphore(8)
        self.errors = {}
        self.day = None
        self.used = 0

    def reserve(self):
        today = datetime.now(ZONE).date()
        if today != self.day:
            self.day, self.used = today, 0
        limit = os.getenv("GUIDE_TRIP_SEARCH_DAILY_LIMIT", "100")
        if not limit.isdecimal() or len(limit) > 9 or self.used >= int(limit):
            return False
        self.used += 1
        return True

    async def get(self, client, url, label, decode, ttl, variant):
        key = (url, variant)
        host = urlsplit(url).hostname
        async with self.locks[hash(key) % len(self.locks)]:
            now = time.monotonic()
            expires, previous = self.cache.get(key, (0, None))
            if expires > now:
                return Result(previous.data, previous.link, "cache")
            for attempt in range(2):
                try:
                    async with self.slots:
                        # A sibling lookup can trigger a cooldown while we queue or back off.
                        if self.errors.get(host, (0, 0))[1] > time.monotonic():
                            return Result(state="cooldown")
                        if not self.reserve():
                            return Result(state="quota")
                        async with client.stream("GET", url, follow_redirects=False, timeout=4) as response:
                            response.raise_for_status()
                            payload = bytearray()
                            async for chunk in response.aiter_bytes(65536):
                                if len(payload) + len(chunk) > 4_000_000:
                                    raise ValueError("oversize")
                                payload.extend(chunk)
                        data = await asyncio.to_thread(decode, payload.decode("utf-8"))
                    if self.errors.get(host, (0, 0))[1] <= time.monotonic():
                        self.errors.pop(host, None)
                    if not data:
                        return Result(state="empty")
                    link = TripLink(title=label, url=url, at=int(time.time()*1000))
                    result = Result(data, link, "ok")
                    self.cache[key] = (time.monotonic()+ttl, result)
                    if len(self.cache) > 96:
                        self.cache.popitem(last=False)
                    return result
                except httpx.HTTPError as exc:
                    status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else 0
                    if attempt == 0 and status in (0, 502, 503, 504):
                        await asyncio.sleep(.2)
                        continue
                    failures, until = self.errors.get(host, (0, 0))
                    count = failures + 1
                    wait = 90 if status in (403, 429) or count >= 3 else 0
                    self.errors[host] = (count, max(until, time.monotonic()+wait))
                    return Result(state=f"http_{status}" if status else "network")
                except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError, OverflowError):
                    return Result(state="schema")


class Tools:
    def __init__(self, client, trace):
        self.client, self.trace = client, trace
        if client not in _pools:
            _pools[client] = Pool()
        self.pool = _pools[client]

    async def call(self, name, url, title, decoder, ttl=180, variant=0):
        start = time.monotonic()
        try:
            async with asyncio.timeout(5.5):
                result = await self.pool.get(self.client, url, title, decoder, ttl, variant)
        except TimeoutError:
            result = Result(state="timeout")
        log.info("trip trace=%s tool=%s state=%s duration_ms=%d",
                 self.trace, name, result.state, (time.monotonic()-start)*1000)
        return result

    async def openings(self, places, dates):
        selected = [p for p in places if p.page][:min(3, len(dates)+1)]
        async def lookup(place):
            return await self.call("hours", place.page, "携程攻略 · "+place.name+"开放时间",
                partial(opening, name=place.name, dates=dates), 3600, variant=tuple(dates))
        results = await asyncio.gather(*(lookup(place) for place in selected))
        return dict(zip(selected, results))

    async def ride(self, origin, city, day, adults, air):
        if origin not in DESTINATIONS or city not in DESTINATIONS or (
                air and not all(DESTINATIONS[c][1] for c in (origin, city))):
            return Result(state="unsupported")
        mode = "机票" if air else "高铁"
        return await self.call("flight" if air else "rail", ride_url(origin, city, day, air),
                               f"同程 · {day} {origin} → {city} {mode}",
                               partial(rides, a=origin, b=city, when=day, air=air, people=adults), variant=adults)

    async def room(self, city, start, end, adults, cid=None):
        cid = cid or HOTEL_IDS.get(city)
        if not cid:
            if city not in DESTINATIONS:
                return Result(state="unsupported")
            slug = DESTINATIONS[city][0]
            places = await self.call("sights", f"https://you.ctrip.com/sight/{slug}.html",
                                     f"携程攻略 · {city}景点", partial(sights, city=city), 3600)
            if not places.data:
                return places
            cid = places.data.city_id
        return await self.call("hotel", hotel_url(cid, start, end, adults),
                               f"Trip.com · {city} {start} 至 {end} · {adults} 位成人",
                               partial(hotels, city_id=cid, start=start, end=end, adults=adults))

    async def weather(self, city, start):
        if (city not in DESTINATIONS or os.getenv("GUIDE_TRIP_WEATHER", "true").lower() != "true"
                or start > (datetime.now(ZONE).date()+timedelta(days=15)).isoformat()):
            return Result(state="unsupported")
        return await self.call("forecast", forecast_url(city),
                               "Open-Meteo · " + city + "天气 · CC BY 4.0", partial(forecast, city=city), 1800)

    async def collect(self, params, dates, timeout=11.5):
        city, origin, adults = params["city"], params["origin"], int(params["people"])
        transport = params.get("transport", "自动")
        start, end = dates[0], dates[-1]
        results = {}
        need_room = start != end and params.get("lodging") != "自理"

        async def route(a, b, day, key):
            if a not in DESTINATIONS or b not in DESTINATIONS:
                results[key] = Result(state="unsupported")
                return
            air = (all(DESTINATIONS[c][1] for c in (a, b)) and transport != "高铁"
                   and (transport == "飞机" or distance(CITIES[a][::-1], CITIES[b][::-1]) > 550))
            for flight in ([True, False] if air and transport == "自动" else [air]):
                result = await self.ride(a, b, day, adults, flight)
                results[key] = result
                if result.data or result.state in ("quota", "cooldown"):
                    break

        async def destination():
            if city not in DESTINATIONS:
                results["sights"] = Result(state="unsupported")
                return
            slug = DESTINATIONS[city][0]
            places = await self.call("sights", f"https://you.ctrip.com/sight/{slug}.html",
                                     f"携程攻略 · {city}景点", partial(sights, city=city), 3600)
            results["sights"] = places
            if places.data and city not in HOTEL_IDS and need_room:
                await accommodation(places.data.city_id)

        async def accommodation(cid):
            results["hotel"] = await self.room(city, start, end, adults, cid)

        async def weather():
            result = await self.weather(city, start)
            if result.state != "unsupported":
                results["weather"] = result

        try:
            async with asyncio.timeout(min(timeout,11.5)):
                async with asyncio.TaskGroup() as group:
                    group.create_task(destination())
                    if need_room and city in HOTEL_IDS:
                        group.create_task(accommodation(HOTEL_IDS[city]))
                    group.create_task(weather())
                    if origin not in ("当地", city) and transport != "自理":
                        group.create_task(route(origin, city, start, "out"))
                        group.create_task(route(city, origin, end, "back"))
        except TimeoutError:
            log.info("trip trace=%s tool=collect state=timeout", self.trace)
        return results
