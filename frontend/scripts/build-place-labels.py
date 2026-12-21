"""Build the self-hosted globe gazetteer from the cached public data extracts."""
import json
import math
import re
import struct
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

PROJECT = Path(__file__).resolve().parents[2]
SOURCE = PROJECT / ".tools" / "terrain-source"
OUTPUT = PROJECT / "frontend" / "public" / "data" / "terrain-v023"
CHINESE = re.compile(r"[\u3400-\u9fff· ]+$")
COUNTY_ENDINGS = ("区", "县", "市", "旗")
CITY_ENDINGS = ("市", "州", "地区", "盟")
TOWN_ENDINGS = ("镇", "乡", "街道", "苏木", "村")
DOMESTIC_CODES = {"CN", "HK", "MO", "TW"}
CITY_ALIASES = {"新乡": "新乡市", "萍乡": "萍乡市"}
CURRENT_COUNTY_NAMES = {"1794651": "双流区", "1798596": "郫都区"}


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def label(longitude, latitude, level, name):
    return [round(float(longitude), 5), round(float(latitude), 5), level, name]


def country_labels():
    data = (SOURCE / "ne_110m_admin_0_countries.dbf").read_bytes()
    count, start, size = struct.unpack_from("<IHH", data, 4)
    offset = 1
    columns = {}
    for field in range(32, start - 1, 32):
        name = data[field:field + 11].split(b"\x00", 1)[0].decode("ascii")
        length = data[field + 16]
        columns[name] = slice(offset, offset + length)
        offset += length
    for index in range(count):
        row = data[start + index * size:start + (index + 1) * size]
        english = row[columns["NAME"]].decode().strip(" \x00")
        if english in ("Taiwan", "Hong Kong", "Macao"):
            continue
        name = "中国" if english == "China" else row[columns["NAME_ZH"]].decode().strip(" \x00") or english
        longitude, latitude = (float(row[columns[key]]) for key in ("LABEL_X", "LABEL_Y"))
        if name and abs(latitude) <= 90 and abs(longitude) <= 180:
            yield float(row[columns["POP_EST"]]), label(longitude, latitude, 0, name)


def records(identity):
    with ZipFile(SOURCE / f"{identity}.zip") as archive, archive.open(f"{identity}.txt") as stream:
        for raw in stream:
            fields = raw.decode().rstrip("\n").split("\t")
            if len(fields) >= 19:
                yield fields


def chinese_name(fields, endings=()):
    names = [name.strip() for name in [fields[1], *fields[3].split(",")] if CHINESE.fullmatch(name.strip())]
    return next((name for name in names if name.endswith(endings)), names[0] if names else "")


def tile_key(longitude, latitude):
    count = 64
    x = int((longitude + 180) / 360 * count)
    y = int((1 - math.asinh(math.tan(math.radians(latitude))) / math.pi) * count / 2)
    return x, y


provinces = json.loads((PROJECT / "test" / "content-data" / "provinces.json").read_text(encoding="utf-8"))
world = list(country_labels())
province_labels = [label(*item["coordinates"], 1, item["name"]) for item in provinces]
world.extend((0, point) for point in province_labels)
admin_names = {}
for line in (SOURCE / "admin1CodesASCII.txt").read_text(encoding="utf-8").splitlines():
    code, name, *_ = line.split("\t")
    admin_names[code] = name
seats = {}
for fields in records("cities15000"):
    population = int(fields[14] or 0)
    domestic_capital = fields[7] in ("PPLC", "PPLA") or fields[8] in {"HK", "MO", "TW"} and fields[7] == "PPLA2"
    if (domestic_capital if fields[8] in DOMESTIC_CODES else population >= 85000 or fields[7] in ("PPLC", "PPLA")):
        world.append((population, label(fields[5], fields[4], 2, chinese_name(fields) or fields[1])))
    code = f"{fields[8]}.{fields[10]}"
    if fields[8] != "CN" and fields[7] in ("PPLC", "PPLA") and code in admin_names:
        if code not in seats or seats[code][0] < population:
            seats[code] = (population, label(fields[5], fields[4], 1, admin_names[code]))
world.extend(seats.values())

domestic = {}
for fields in records("CN"):
    code = fields[7]
    if code == "ADM2":
        name = chinese_name(fields, CITY_ENDINGS)
        name = CITY_ALIASES.get(name, name)
        if name and not name.endswith(TOWN_ENDINGS):
            world.append((int(fields[14] or 0), label(fields[5], fields[4], 2, name)))
        continue
    if code != "ADM3":
        continue
    name = CURRENT_COUNTY_NAMES.get(fields[0]) or chinese_name(fields, COUNTY_ENDINGS)
    if not name.endswith(COUNTY_ENDINGS):
        continue
    point = label(fields[5], fields[4], 3, name)
    longitude, latitude = point[:2]
    key = (fields[10], fields[11], name, round(longitude, 1), round(latitude, 1))
    domestic[key] = point

groups = defaultdict(list)
for point in domestic.values():
    groups[tile_key(*point[:2])].append(point)
for (x, y), candidates in groups.items():
    candidates.sort(key=lambda entry: entry[3])
    write_json(OUTPUT / "places" / str(x) / f"{y}.json", candidates)

domestic_provinces = {tuple(point) for point in province_labels}
world.sort(key=lambda entry: (3 if entry[1][2] == 1 and tuple(entry[1]) not in domestic_provinces else entry[1][2],
                              -entry[0], entry[1][3]))
world_points = list({tuple(point): point for _, point in world}.values())
write_json(OUTPUT / "places-world.json", {
    "points": world_points,
    "tiles": [f"{x}/{y}" for x, y in sorted(groups)],
})
print(f"{len(world_points)} world labels, {len(domestic)} county-level labels in {len(groups)} tiles")
