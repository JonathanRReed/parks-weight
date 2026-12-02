#!/usr/bin/env python3
"""Draw NPS units from the NPS boundary service at the atlas scale (40 m per SVG unit).

Usage:
  python3 scripts/nps_unit.py                       # apply every unit in UNITS to lands.json and land-shapes.json
  python3 scripts/nps_unit.py --show CHIR [--eps E]  # print one unit's encoded shape as JSON

The boundary is the NPS Land Resources Division unit boundary. Acreage is NPS gross area from the
acreage report for September 30, 2026 (Listing of Acreage, column K). rebuild_lands.py --federal calls
apply() after it writes, so a rebuild keeps these outlines. Standard library only. Downloads are cached
in the system temp directory.
"""
from __future__ import annotations

import json
import math
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(tempfile.gettempdir()) / "pas-nps"
SERVICE = (
    "https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/"
    "NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2/query"
)
UA = "ParksAndScale/1.0 (atlas rebuild)"
R = 6371000.0
Q = 40.0  # meters per SVG unit, same as every other shape
ACRE_KM2 = 0.0040468564224
MAX_RINGS = 18

KIND_META = {
    "national_monument": "National monument",
    "national_recreation": "National recreation area, seashore, or lakeshore",
}

# Unit code: (atlas name, NPS gross acres on 09/30/2026, simplify tolerance in degrees or None for automatic).
# Only units whose NPS boundary area agrees with that acreage within 10% belong here. The first twelve keep
# the tolerance they were first drawn with, so the script reproduces them exactly.
UNITS = {
    "LAKE": ("Lake Mead National Recreation Area", 1495855.53, 0.002),
    "BICA": ("Bighorn Canyon National Recreation Area", 120296.20, 0.001),
    "ORPI": ("Organ Pipe Cactus National Monument", 330691.83, 0.001),
    "SAMO": ("Santa Monica Mountains National Recreation Area", 153121.09, 0.001),
    "ELMA": ("El Malpais National Monument", 114247.25, 0.001),
    "ROLA": ("Ross Lake National Recreation Area", 117574.59, 0.001),
    "APIS": ("Apostle Islands National Lakeshore", 69377.43, 0.001),
    "GUIS": ("Gulf Islands National Seashore", 138306.64, 0.001),
    "LACH": ("Lake Chelan National Recreation Area", 61939.15, 0.001),
    "PIRO": ("Pictured Rocks National Lakeshore", 73241.34, 0.001),
    "GOGA": ("Golden Gate National Recreation Area", 82347.82, 0.001),
    "SLBE": ("Sleeping Bear Dunes National Lakeshore", 71318.57, 0.001),
    "CRMO": ("Craters Of The Moon National Monument", 53437.64, None),
    "LABE": ("Lava Beds National Monument", 46692.42, None),
    "VICR": ("Virgin Islands Coral Reef National Monument", 12708.07, None),
    "BAND": ("Bandelier National Monument", 33676.67, None),
    "JODA": ("John Day Fossil Beds National Monument", 14062.19, None),
    "HAFO": ("Hagerman Fossil Beds National Monument", 4351.15, None),
    "JECA": ("Jewel Cave National Monument", 1273.51, None),
    "PETR": ("Petroglyph National Monument", 7204.43, None),
    "EFMO": ("Effigy Mounds National Monument", 2526.39, None),
    "AGFO": ("Agate Fossil Beds National Monument", 3057.87, None),
    "ORCA": ("Oregon Caves National Monument and Preserve", 4554.03, None),
    "DETO": ("Devils Tower National Monument", 1347.21, None),
    "TONT": ("Tonto National Monument", 1120.00, None),
    "ALFL": ("Alibates Flint Quarries National Monument", 1370.97, None),
    "ELMO": ("El Morro National Monument", 1278.72, None),
    "MOCA": ("Montezuma Castle National Monument", 1015.52, None),
    "HOVE": ("Hovenweep National Monument", 784.93, None),
    "CAVO": ("Capulin Volcano National Monument", 792.84, None),
    "LIBI": ("Little Bighorn Battlefield National Monument", 765.34, None),
    "FOUN": ("Fort Union National Monument", 720.60, None),
    "GICL": ("Gila Cliff Dwellings National Monument", 533.13, None),
    "CAGR": ("Casa Grande Ruins National Monument", 472.50, None),
    "CANE": ("Camp Nelson National Monument", 464.97, None),
    "TUZI": ("Tuzigoot National Monument", 811.89, None),
    "NAVA": ("Navajo National Monument", 360.00, None),
    "RUCA": ("Russell Cave National Monument", 310.45, None),
    "PIPE": ("Pipestone National Monument", 297.08, None),
    "FOFR": ("Fort Frederica National Monument", 305.34, None),
    "AZRU": ("Aztec Ruins National Monument", 318.40, None),
    "FOMA": ("Fort Matanzas National Monument", 300.11, None),
    "TICA": ("Timpanogos Cave National Monument", 250.00, None),
    "BOWA": ("Booker T. Washington National Monument", 239.01, None),
    "CABR": ("Cabrillo National Monument", 159.94, None),
    "RABR": ("Rainbow Bridge National Monument", 160.00, None),
    "FOMR": ("Fort Monroe National Monument", 367.12, None),
    "DEPO": ("Devils Postpile National Monument", 800.19, None),
    "CHYO": ("Charles Young Buffalo Soldiers National Monument", 59.66, None),
    "FOMC": ("Fort McHenry National Monument and Historic Shrine", 43.26, None),
    "PISP": ("Pipe Spring National Monument", 40.00, None),
    "YUHO": ("Yucca House National Monument", 195.07, None),
    "TULE": ("Tule Lake National Monument", 37.39, None),
    "MISP": ("Mill Springs Battlefield National Monument", 1455.94, None),
    "GOIS": ("Governors Island National Monument", 22.91, None),
    "CASA": ("Castillo de San Marcos National Monument", 19.38, None),
    "FOST": ("Fort Stanwix National Monument", 15.52, None),
    "CECH": ("César E. Chávez National Monument", 116.56, None),
    "MEMY": ("Medgar and Myrlie Evers Home National Monument", 0.74, None),
    "AFBG": ("African Burial Ground National Monument", 0.35, None),
    "WACO": ("Waco Mammoth National Monument", 107.23, None),
    "DEWA": ("Delaware Water Gap National Recreation Area", 68710.27, None),
    "AMIS": ("Amistad National Recreation Area", 62945.15, None),
    "PORE": ("Point Reyes National Seashore", 71026.44, None),
    "CAHA": ("Cape Hatteras National Seashore", 28385.74, None),
    "CACO": ("Cape Cod National Seashore", 43591.19, None),
    "GATE": ("Gateway National Recreation Area", 26610.45, None),
    "CANA": ("Canaveral National Seashore", 57661.69, None),
    "CALO": ("Cape Lookout National Seashore", 28243.36, None),
    "CUIS": ("Cumberland Island National Seashore", 36346.83, None),
    "GARI": ("Gauley River National Recreation Area", 11484.40, None),
    "CHAT": ("Chattahoochee River National Recreation Area", 12416.50, None),
    "CHIC": ("Chickasaw National Recreation Area", 9898.63, None),
    "FIIS": ("Fire Island National Seashore", 19580.65, None),
    "CURE": ("Curecanti National Recreation Area", 43590.56, None),
}

# Not national monuments, though PAD-US files them that way. Removed with their shapes. Each is on the NPS
# National Natural Landmarks list, except Seney, which is a national wildlife refuge (its landmark is Strangmoor Bog).
DROP = {
    "national-monument-mi-seney-national-wildlife-refuge-national-natural-landmark",
    "national-monument-ny-montezuma-marshes-nnl",
    "national-monument-mt-middle-fork-canyon-national-natural-landmark",
    "national-monument-sd-the-castles-national-natural-landmark",
    "national-monument-nh-floating-islands-national-natural-landmark",
    "national-monument-mt-capitol-rock-national-natural-landmark",
    "national-monument-mo-cupola-pond-national-natural-landmark",
    "national-monument-or-mount-howard-east-peak-national-natural-landmark",
    "national-monument-wv-big-run-bog-national-natural-landmark",
    "national-monument-wv-blister-run-swamp-national-natural-landmark",
}

# NPS units whose boundary area and gross acreage disagree by more than 10%. They are drawn from the NPS
# boundary and labeled with the area of that drawn boundary, so the outline and the number agree.
# The figures are the boundary as drawn over the NPS gross acres on 09/30/2026.
NPS_DRAWN = {
    "GEWA": "George Washington Birthplace National Monument",  # 1.10
    "STLI": "Statue of Liberty National Monument",  # 1.18
    "CACL": "Castle Clinton National Monument",  # 1.27
    "LARO": "Lake Roosevelt National Recreation Area",  # 0.78
    "MNRR": "Missouri National Recreational River",  # 1.41
}

# State lists checked against NPS.
STATES = {"Dinosaur National Monument": ["CO", "UT"]}

# Rows PAD-US names wrongly or files under no state, by id. Attu Island, the Kiska Island occupation site
# and the B-24D crash site on Atka Island are three of the nine sites in Presidential Proclamation 8327
# (2008). Public Law 116-9 redesignated the Alaska sites as Aleutian Islands World War II National Monument.
RENAME = {
    "national-monument-us-attu-battlefield-and-u-s-army-and-navy-airfields-national-h": (
        "Aleutian Islands World War II National Monument - Attu Island",
        ["AK"],
    ),
    "national-monument-us-aleutian-islands-world-war-ii-national-monument-kiska-area-": (
        "Aleutian Islands World War II National Monument - Kiska Area 4",
        ["AK"],
    ),
    "national-monument-ak-aleutian-islands-world-war-ii-national-monument-atka-area-1": (
        "Aleutian Islands World War II National Monument - Atka Area 1",
        ["AK"],
    ),
}


def fetch(code: str) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{code}.geojson"
    if not path.exists():
        params = {"where": f"UNIT_CODE='{code}'", "outFields": "UNIT_CODE,UNIT_NAME,STATE", "outSR": 4326, "f": "geojson"}
        req = urllib.request.Request(SERVICE + "?" + urllib.parse.urlencode(params), headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=180) as r:
            path.write_bytes(r.read())
    data = json.loads(path.read_text())
    feats = data.get("features") or []
    if len(feats) != 1:
        raise SystemExit(f"{code}: expected one boundary, got {len(feats)}")
    return feats[0]


def polygons(geom):
    return geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]


def ring_m2(ring) -> float:
    lat0 = sum(p[1] for p in ring) / len(ring)
    a = sum(ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1] for i in range(len(ring) - 1))
    return abs(a) / 2 * (math.radians(1) * R) ** 2 * math.cos(math.radians(lat0))


def boundary_km2(geom) -> float:
    """Area inside the boundary, holes subtracted."""
    return sum(ring_m2(p[0]) - sum(ring_m2(h) for h in p[1:]) for p in polygons(geom)) / 1e6


def simplify(pts, eps):
    if len(pts) <= 6 or eps <= 0:
        return pts

    def dist(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx == 0 and dy == 0:
            return math.hypot(p[0] - a[0], p[1] - a[1])
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
        return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))

    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = -1.0, i
        for k in range(i + 1, j):
            d = dist(pts[k], pts[i], pts[j])
            if d > best:
                best, idx = d, k
        if best > eps:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    out = [p for p, k in zip(pts, keep) if k]
    return out if len(out) >= 4 else pts


def encode(geom, eps=None) -> dict:
    """Outer rings only, largest first; small pieces dropped. Coordinates in 40 m units, north up."""
    rings = sorted(((ring_m2(p[0]), [(float(x), float(y)) for x, y, *_ in p[0]]) for p in polygons(geom)), key=lambda t: -t[0])
    total = sum(m2 for m2, _ in rings)
    min_m2 = min(250_000, 0.02 * total)
    kept = [r for i, (m2, r) in enumerate(rings) if (i == 0 or m2 >= min_m2) and i < MAX_RINGS]
    xs = [p[0] for r in kept for p in r]
    ys = [p[1] for r in kept for p in r]
    if eps is None:
        span = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
        eps = min(0.002, span * 0.004)
    kept = [simplify(r, eps) for r in kept]
    pts = [p for r in kept for p in r]
    lon0 = sum(p[0] for p in pts) / len(pts)
    lat0 = sum(p[1] for p in pts) / len(pts)
    cos0 = math.cos(math.radians(lat0))
    proj = [[(R * math.radians(lon - lon0) * cos0 / Q, -R * math.radians(lat - lat0) / Q) for lon, lat in r] for r in kept]
    span_units = max(max(x for r in proj for x, _ in r) - min(x for r in proj for x, _ in r), max(y for r in proj for _, y in r) - min(y for r in proj for _, y in r))
    # Whole units for anything over 8 km across, finer for small units so they keep their shape.
    digits = 0 if span_units >= 200 else 1 if span_units >= 20 else 2
    parts, bx, by, area = [], [], [], 0.0
    for r in proj:
        cmds, prev = [], None
        for x, y in r:
            c = (round(x, digits) if digits else int(round(x)), round(y, digits) if digits else int(round(y)))
            if c != prev:
                cmds.append(c)
                prev = c
        if len(cmds) < 4:
            continue
        bx += [c[0] for c in cmds]
        by += [c[1] for c in cmds]
        parts.append("M" + "L".join(f"{num(x)} {num(y)}" for x, y in cmds) + "Z")
        area += abs(sum(cmds[i][0] * cmds[(i + 1) % len(cmds)][1] - cmds[(i + 1) % len(cmds)][0] * cmds[i][1] for i in range(len(cmds)))) / 2
    return {
        "d": "".join(parts),
        "bbox": [num(min(bx)), num(min(by)), num(max(bx)), num(max(by))],
        "km2": round(area * Q * Q / 1e6, 2 if area * Q * Q >= 1e6 else 5),
        "lat": round(lat0, 4),
        "lon": round(lon0, 4),
    }


def num(v):
    if isinstance(v, float):
        v = round(v, 2)
        return int(v) if v == int(v) else v
    return v


def path_km2(d: str) -> float:
    total = 0.0
    for part in re.findall(r"M[^M]*", d):
        n = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", part)]
        pts = list(zip(n[::2], n[1::2]))
        total += abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2
    return total * Q * Q / 1e6


def states_of(feature) -> list[str]:
    return [s for s in re.split(r"[^A-Z]+", feature["properties"]["STATE"] or "") if len(s) == 2]


def correct(meta: list, shapes: list) -> tuple[list, list]:
    """Redraw the listed NPS units on lands rows held in memory and return the new (meta, shapes).

    Writes nothing. Any failed fetch or missing row raises before the caller writes a file.
    """
    pairs = [(m, s) for m, s in zip(meta, shapes) if m["slug"] not in DROP]
    by_name = {}
    for m, s in pairs:
        by_name.setdefault(m["name"], []).append((m, s))

    def row(name):
        hits = by_name.get(name, [])
        if len(hits) != 1:
            raise SystemExit(f"{name}: expected one row in lands.json, found {len(hits)}")
        return hits[0]

    def draw(code, name, acres, eps=None):
        m, s = row(name)
        feature = fetch(code)
        e = encode(feature["geometry"], eps)
        if acres is None:  # label with the area of the boundary as drawn
            acres = round(path_km2(e["d"]) / ACRE_KM2, 2)
        states = states_of(feature)
        km2 = acres * ACRE_KM2
        # Keep five decimals under 1 km², as encode() does, so sub-hectare units don't round to 0.
        m.update(acres=acres, km2=round(km2, 2 if km2 >= 1 else 5), states=states, lat=e["lat"], lon=e["lon"])
        m["description"] = f"{KIND_META[m['kind']]} in {' and '.join(states)}. True-scale outline from official boundaries."
        s.update(km2=e["km2"], d=e["d"], bbox=e["bbox"], acres=acres, states=states)
        print(f"{code} {name}: {acres} acres, outline {e['km2']} km2 ({e['km2'] / (acres * ACRE_KM2):.3f} of label)")

    for code, (name, acres, eps) in UNITS.items():
        draw(code, name, acres, eps)
    for code, name in NPS_DRAWN.items():
        draw(code, name, None)

    for name, states in STATES.items():
        m, s = row(name)
        m["states"] = s["states"] = states
        m["description"] = f"{KIND_META[m['kind']]} in {' and '.join(states)}. True-scale outline from official boundaries."

    for slug, (name, states) in RENAME.items():
        hits = [(m, s) for m, s in pairs if m["slug"] == slug]
        if len(hits) != 1:
            raise SystemExit(f"{slug}: expected one row in lands.json, found {len(hits)}")
        m, s = hits[0]
        m["name"] = s["name"] = name
        m["states"] = s["states"] = states
        m["description"] = f"{KIND_META[m['kind']]} in {' and '.join(states)}. True-scale outline from official boundaries."
        m["wiki"] = "https://en.wikipedia.org/wiki/Special:Search?search=" + urllib.parse.quote(name)

    for kind in KIND_META:
        rows = sorted((p for p in pairs if p[0]["kind"] == kind), key=lambda p: (-p[0]["acres"], p[0]["rank"]))
        for rank, (m, s) in enumerate(rows, 1):
            m["rank"] = s["rank"] = rank
    pairs.sort(key=lambda p: (p[0]["kind"], p[0]["rank"]))
    return [m for m, _ in pairs], [s for _, s in pairs]


def write_lands(root: Path, meta: list, shapes: list) -> None:
    (root / "lands.json").write_text(json.dumps(meta, separators=(",", ":")))
    (root / "land-shapes.json").write_text(json.dumps({"lands": shapes}, separators=(",", ":")))
    print(f"wrote {len(meta)} lands")


def apply(root: Path = ROOT) -> None:
    meta = json.loads((root / "lands.json").read_text())
    shapes = json.loads((root / "land-shapes.json").read_text())["lands"]
    write_lands(root, *correct(meta, shapes))


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--show"] and len(args) >= 2:
        eps = float(args[args.index("--eps") + 1]) if "--eps" in args else None
        f = fetch(args[1])
        print(json.dumps({**encode(f["geometry"], eps), "boundary_km2": round(boundary_km2(f["geometry"]), 2), "states": states_of(f)}))
    elif not args:
        apply()
    else:
        print(__doc__)
        sys.exit(2)
