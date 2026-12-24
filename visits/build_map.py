#!/usr/bin/env python3
"""Neighborhood outlines for the "Where he's been" map -> data/visits_map.json.

Source: NYC City Planning's 2020 Neighborhood Tabulation Areas (NYC Open Data 9nt8-h7nd,
water excluded). Lines are simplified to about 15 meters so the file stays small.
Run from the repo root:  python3 visits/build_map.py   (needs shapely 2)
"""
import json, math, urllib.request
import shapely
from shapely.geometry import shape

URL = "https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?$limit=400"
W, LAT0, TOL = 1000, 40.7, 0.00018
gj = json.load(urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "map-build"}), timeout=60))
F = gj["features"]
assert len(F) == 262, len(F)
k = math.cos(math.radians(LAT0))
G = [shape(f["geometry"]).simplify(TOL) for f in F]
x0, y0, x1, y1 = shapely.total_bounds(G)
s = W / ((x1 - x0) * k)
out = {"w": W, "h": round((y1 - y0) * s), "proj": {"minx": x0, "maxy": y1, "k": k, "scale": s}, "areas": []}
for f, g in zip(F, G):
    d = ""
    for p in getattr(g, "geoms", [g]):
        if p.area < 4e-7:
            continue
        for r in [p.exterior, *p.interiors]:
            pts = [((x - x0) * k * s, (y1 - y) * s) for x, y in r.coords[:-1]]
            d += "M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + "Z"
    q = f["properties"]
    # ntatype 0 = residential neighborhood; the rest are parks, airports, cemeteries and the like
    out["areas"].append({"n": q["ntaname"], "b": q["boroname"], "r": q["ntatype"] == "0", "d": d})
json.dump(out, open("data/visits_map.json", "w"), separators=(",", ":"))
print(out["w"], out["h"], sum(a["r"] for a in out["areas"]), "residential neighborhoods")
