"""Convert the Natural Earth 1:50m land and disputed line archives into globe paths."""
import json
import math
from collections import defaultdict
from itertools import pairwise
from pathlib import Path
from struct import iter_unpack, unpack_from
from zipfile import ZipFile

PROJECT = Path(__file__).resolve().parents[2]
SOURCE = PROJECT / ".tools" / "terrain-source"
DATA = PROJECT / "frontend" / "public" / "data"
NEAR_CHINA = 0.10


def line_records(kind):
    name = f"ne_50m_admin_0_boundary_lines_{kind}"
    with ZipFile(SOURCE / f"{name}.zip") as archive:
        attributes = archive.read(name + ".dbf")
        shapes = archive.read(name + ".shp")
    count, header, size = unpack_from("<IHH", attributes, 4)
    offset = 1
    columns = {}
    for field in range(32, header - 1, 32):
        key = attributes[field:field + 11].split(b"\0", 1)[0].decode()
        length = attributes[field + 16]
        columns[key] = slice(offset, offset + length)
        offset += length
    offset = 100
    for index in range(count):
        length = unpack_from(">i", shapes, offset + 4)[0] * 2
        record = memoryview(shapes)[offset + 8:offset + 8 + length]
        offset += length + 8
        if unpack_from("<i", record)[0] != 3:
            continue
        row = attributes[header + index * size:header + (index + 1) * size]
        label = row[columns["FEATURECLA"]].decode().strip()
        disputed = kind == "disputed_areas" or not label.startswith("International boundary")
        part_count, point_count = unpack_from("<ii", record, 36)
        vertices = 44 + 4 * part_count
        starts = [start for start, in iter_unpack("<i", record[44:vertices])] + [point_count]
        points = [tuple(round(value, 4) for value in point) for point in iter_unpack("<dd", record[vertices:])]
        for start, end in pairwise(starts):
            yield disputed, points[start:end]


def china_edges():
    index = defaultdict(list)
    china = json.loads((DATA / "china.json").read_text(encoding="utf-8"))
    for feature in china["features"]:
        geometry = feature["geometry"]
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        for polygon in polygons:
            for (ax, ay), (bx, by) in pairwise(polygon[0]):
                for x in range(math.floor(min(ax, bx) - NEAR_CHINA), math.floor(max(ax, bx) + NEAR_CHINA) + 1):
                    for y in range(math.floor(min(ay, by) - NEAR_CHINA), math.floor(max(ay, by) + NEAR_CHINA) + 1):
                        index[(x, y)].append((ax, ay, bx - ax, by - ay))
    return index


def follows_china_outline(a, b, edges):
    x, y = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    for ax, ay, dx, dy in edges.get((math.floor(x), math.floor(y)), ()):
        length2 = dx * dx + dy * dy
        u = min(1, max(0, ((x - ax) * dx + (y - ay) * dy) / length2)) if length2 else 0
        if (x - ax - dx * u) ** 2 + (y - ay - dy * u) ** 2 <= NEAR_CHINA ** 2:
            return True
    return False


edges = china_edges()
seen = set()
paths = {"solid": [], "disputed": []}
source = list(line_records("land")) + list(line_records("disputed_areas"))
for disputed, points in sorted(source, key=lambda record: not record[0]):
    group = paths["disputed" if disputed else "solid"]
    path = []
    for a, b in pairwise(points):
        key = tuple(sorted((a, b)))
        if a == b or key in seen or follows_china_outline(a, b, edges):
            if path:
                group.append(path)
                path = []
            continue
        seen.add(key)
        if not path:
            path.append(a)
        path.append(b)
    if path:
        group.append(path)

output = DATA / "terrain-v023" / "boundaries.json"
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(paths, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{len(paths['solid'])} ordinary and {len(paths['disputed'])} disputed boundary paths")
