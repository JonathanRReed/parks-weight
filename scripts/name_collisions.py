#!/usr/bin/env python3
"""Split state parks and state forests that PAD-US merged by name.

PAD-US sometimes files different places that share a name as one record, so one "Clear Lake State Park"
held the park in California and the park in Michigan, 3,170 km apart, and its acreage summed both.
rebuild_lands.py also places a record in the state at the average of all its points, which for such
a record lands between the parks (Nebraska, for Clear Lake).

A state park or state forest is a collision when two of its pieces are more than GAP_KM apart, measured
as the largest gap in a minimum spanning tree over the pieces' bounding boxes. Real large units have long
spans but no big gaps: Tanana Valley State Forest spans 381 km with no gap over 33 km. EXCEPTIONS lists
the records over GAP_KM that are one real system, all in their listed state.

For each collision, keep one cluster of pieces (pieces within GAP_KM of each other):
- the cluster in the record's listed state nearest the record's lat/lon, checked against us-states.json;
- if no cluster lies in the listed state, the listed state came from the midpoint, so keep the largest
  cluster and take its state.
Drop the rest, redraw the kept pieces around their own center, and set acres and km2 to the drawn area.
Ids stay as they are. Ranks for both kinds are recomputed.

Run on its own to fix lands.json and land-shapes.json in place: python3 scripts/name_collisions.py
rebuild_lands.py calls fix() on the rows in memory before it writes. Running it twice changes nothing.

Two cleanups on every lands row ride along:
- A row whose path has no area (its points collapsed onto a line when simplified) is removed, record
  and shape together, because there is nothing to draw.
- km2 keeps five decimals under 1 km², on the record and on the shape, so small places don't round to 0.
  A shape's km2 is the area of its path.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
R = 6371000.0
ACRE_M2 = 4046.8564224
ACRE_KM2 = 0.0040468564224
KINDS = ("state_park", "state_forest")
KIND_LABEL = {"state_park": "State park", "state_forest": "State forest"}
GAP_KM = 150.0

# Over GAP_KM but one real system in one state, by id (slug), so a same-named row elsewhere is still
# checked. Largest gap and full span in km. Keep in step with STATE_GAP_ALLOW in scripts/check.mjs.
EXCEPTIONS = {
    "state-park-wi-ice-age-trail-nw": "Ice Age Trail segments in WI, gap 179, span 216",
    "state-park-mt-montana-fish-wildlife-and-parks": "agency holdings in MT, gap 263, span 640",
    "state-forest-nd-north-dakota-state-forest-service-land": "agency holdings in ND, gap 277, span 277",
    "state-park-sd-south-dakota-game-fish-and-parks-wildlife-division": "agency holdings in SD, gap 466, span 557",
}


def km2_value(km2: float) -> float:
    return round(km2, 2 if km2 >= 1 else 5)


def parse_rings(d: str, q: float) -> list[dict]:
    rings = []
    for chunk in d.split("M"):
        nums = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", chunk)]
        if len(nums) < 6:
            continue
        pts = list(zip(nums[0::2], nums[1::2]))
        twice = 0.0
        for i, (x1, y1) in enumerate(pts):
            x2, y2 = pts[(i + 1) % len(pts)]
            twice += x1 * y2 - x2 * y1
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        rings.append({"pts": pts, "bbox": (min(xs), min(ys), max(xs), max(ys)), "m2": abs(twice) / 2 * q * q})
    return rings


def gap_km(a, b, q: float) -> float:
    dx = max(0.0, max(a[0], b[0]) - min(a[2], b[2]))
    dy = max(0.0, max(a[1], b[1]) - min(a[3], b[3]))
    return math.hypot(dx, dy) * q / 1000


def clusters(rings: list[dict], q: float) -> list[list[dict]]:
    parent = list(range(len(rings)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(rings)):
        for j in range(i + 1, len(rings)):
            if gap_km(rings[i]["bbox"], rings[j]["bbox"], q) <= GAP_KM:
                parent[find(i)] = find(j)
    groups: dict[int, list[dict]] = {}
    for i, ring in enumerate(rings):
        groups.setdefault(find(i), []).append(ring)
    return list(groups.values())


def point_in_ring(x, y, ring) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def state_at(lon, lat, states) -> str:
    for s in states:
        if any(point_in_ring(lon, lat, ring) for ring in s["rings"]):
            return s["st"]
    return ""


def to_lonlat(pts, lat0, lon0, q):
    cos0 = math.cos(math.radians(lat0))
    return [(lon0 + math.degrees(x * q / (R * cos0)), lat0 - math.degrees(y * q / R)) for x, y in pts]


def redraw(lonlat_rings, q):
    """Project lon/lat rings around their own center, as rebuild_lands.py does for one place."""
    pts = [p for ring in lonlat_rings for p in ring]
    lon0 = sum(p[0] for p in pts) / len(pts)
    lat0 = sum(p[1] for p in pts) / len(pts)
    cos0 = math.cos(math.radians(lat0))
    parts, xs, ys, m2 = [], [], [], 0.0
    for ring in lonlat_rings:
        cmds = []
        for lon, lat in ring:
            p = (int(round(R * math.radians(lon - lon0) * cos0 / q)), int(round(-R * math.radians(lat - lat0) / q)))
            if not cmds or cmds[-1] != p:
                cmds.append(p)
        if len(cmds) < 4:
            continue
        parts.append("M" + "L".join(f"{x} {y}" for x, y in cmds) + "Z")
        xs += [p[0] for p in cmds]
        ys += [p[1] for p in cmds]
        twice = sum(cmds[i][0] * cmds[(i + 1) % len(cmds)][1] - cmds[(i + 1) % len(cmds)][0] * cmds[i][1] for i in range(len(cmds)))
        m2 += abs(twice) / 2 * q * q
    return "".join(parts), [min(xs), min(ys), max(xs), max(ys)], m2, lat0, lon0


def centroid(cluster, lat0, lon0, q):
    biggest = max(cluster, key=lambda r: r["m2"])
    xs = [p[0] for p in biggest["pts"]]
    ys = [p[1] for p in biggest["pts"]]
    return to_lonlat([(sum(xs) / len(xs), sum(ys) / len(ys))], lat0, lon0, q)[0]


def fix(meta: list, shapes: list, states: list) -> tuple[list, list, list[str]]:
    """Fix name collisions on rows held in memory. Returns (meta, shapes, one line per change). Writes nothing."""
    notes = []
    flat = [(m, s) for m, s in zip(meta, shapes) if s.get("d") and sum(r["m2"] for r in parse_rings(s["d"], s.get("q") or 40)) <= 0]
    for m, _ in flat:
        notes.append(f"{m['slug']}: removed, its path has no area ({m['acres']} acres listed)")
    if flat:
        gone = {id(m) for m, _ in flat}
        kept_pairs = [(m, s) for m, s in zip(meta, shapes) if id(m) not in gone]
        meta, shapes = [m for m, _ in kept_pairs], [s for _, s in kept_pairs]
    for m, s in zip(meta, shapes):
        if m["kind"] not in KINDS or m["slug"] in EXCEPTIONS or not s.get("d"):
            continue
        q = s.get("q") or 40
        groups = clusters(parse_rings(s["d"], q), q)
        if len(groups) < 2:
            continue
        listed = (m.get("states") or [""])[0]
        located = []
        for g in groups:
            lon, lat = centroid(g, m["lat"], m["lon"], q)
            located.append((g, lon, lat, state_at(lon, lat, states)))
        home = [c for c in located if c[3] == listed]
        if home:
            keep = min(home, key=lambda c: math.hypot(c[1] - m["lon"], c[2] - m["lat"]))
        else:
            keep = max(located, key=lambda c: sum(r["m2"] for r in c[0]))
        d, bbox, m2, lat0, lon0 = redraw([to_lonlat(r["pts"], m["lat"], m["lon"], q) for r in keep[0]], q)
        before = m["acres"]
        acres = round(m2 / ACRE_M2, 2)
        state = keep[3] or listed
        dropped = ", ".join(f"{c[3] or '?'} {sum(r['m2'] for r in c[0]) / ACRE_M2:,.0f} ac" for c in located if c is not keep)
        m.update(acres=acres, km2=km2_value(acres * ACRE_KM2), lat=round(lat0, 4), lon=round(lon0, 4), states=[state])
        m["description"] = f"{KIND_LABEL[m['kind']]} in {state}. True-scale outline from official boundaries."
        s.update(d=d, bbox=bbox, acres=acres, km2=km2_value(m2 / 1e6), states=[state])
        notes.append(f"{m['slug']}: {before:,.2f} -> {acres:,.2f} acres, kept {state}" + ("" if home else f" (listed {listed} held none)") + f", dropped {dropped}")

    for m in meta:
        if isinstance(m.get("acres"), (int, float)) and m["acres"] * ACRE_KM2 < 1:
            m["km2"] = km2_value(m["acres"] * ACRE_KM2)
    # Shapes stored with two decimals under 1 km² (0.0 for the smallest): use the path's own area.
    for s in shapes:
        km2 = s.get("km2")
        if isinstance(km2, (int, float)) and km2 < 1 and km2 == round(km2, 2) and s.get("d"):
            drawn = km2_value(sum(r["m2"] for r in parse_rings(s["d"], s.get("q") or 40)) / 1e6)
            if drawn != km2:
                s["km2"] = drawn

    pairs = list(zip(meta, shapes))
    for kind in sorted({m["kind"] for m in meta}):
        rows = sorted((p for p in pairs if p[0]["kind"] == kind), key=lambda p: (-p[0]["acres"], p[0]["rank"]))
        for rank, (m, s) in enumerate(rows, 1):
            m["rank"] = s["rank"] = rank
    pairs.sort(key=lambda p: (p[0]["kind"], p[0]["rank"]))
    return [m for m, _ in pairs], [s for _, s in pairs], notes


def load_states(root: Path) -> list:
    return json.loads((root / "us-states.json").read_text())


def main() -> None:
    meta_path, shapes_path = ROOT / "lands.json", ROOT / "land-shapes.json"
    meta = json.loads(meta_path.read_text())
    shapes = json.loads(shapes_path.read_text())["lands"]
    meta, shapes, notes = fix(meta, shapes, load_states(ROOT))
    for line in notes:
        print(line)
    out_meta = json.dumps(meta, separators=(",", ":"))
    out_shapes = json.dumps({"lands": shapes}, separators=(",", ":"))
    if out_meta == meta_path.read_text() and out_shapes == shapes_path.read_text():
        print("no changes")
        return
    meta_path.write_text(out_meta)
    shapes_path.write_text(out_shapes)
    print(f"wrote {len(meta)} lands, {len(notes)} rows changed or removed")


if __name__ == "__main__":
    if sys.argv[1:]:
        print(__doc__)
        sys.exit(2)
    main()
