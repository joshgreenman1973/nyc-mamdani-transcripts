#!/usr/bin/env python3
"""Merge every known stop outside City Hall and Gracie Mansion -> data/visits.json.

Two inputs:
  1. The mayor's own calendar, March-June 2026, released under the Freedom of Information Law
     and geocoded for joshgreenman1973.github.io/experiments/mamdani-schedules/. Pass that
     project's folder as the first argument.
  2. visits/stops.json: the checked list for the other months (visits/update.py adds to it), from the press office's daily
     schedule ("adv") or from a transcript or release that names the place ("txt", with a quote).

Run from the repo root:  python3 visits/build_visits.py ~/Experiments/mamdani-schedules
"""
import json, math, re, sys
from collections import Counter
from pathlib import Path
from shapely.geometry import shape, Point
import urllib.request

CAL = Path(sys.argv[1]).expanduser()
S = json.load(open(CAL / "data/schedules.json"))
MATCH = json.load(open(CAL / "data/transcript-matches.json"))["items"]
CORPUS = json.load(open("data/corpus.json"))["items"]
BYURL = {i["url"]: i for i in CORPUS}
STOPS = json.load(open("visits/stops.json"))
CHECKED = json.load(open("visits/checked.json"))
# Announced in-person events with no usable address: about 100 through Dec. 23, 2026 (counted by hand,
# outside March-June), plus those the updater has logged since. Rounded to the nearest 10.
UNPLACED = round((76 + len(CHECKED["unplaced"])) / 5) * 5  # announced in-person events with no location found, July-December and January-February

# Calendar entries that are staff prep or a hold, not a stop of their own.
SKIP = re.compile(r"^(HOLD|Pre-Meet|Prep for|\[TEAMS\]|On Topic|Off Topic|LGA Briefing|Run Through|New Media Block|Mayor/CD)", re.I)
# Entries whose wording only an insider would follow.
RETITLE = {
    "100 Days Press Facing Event: GOTC Press Conference w/ Gov. Hochul": "Press conference with Gov. Hochul",
    "100 Days Press Facing Event: GOTC 2K Queens Visit": "2-K visit in Queens",
    "100 Days Press Event: GOTC 2K Brooklyn Visit": "2-K visit in Brooklyn",
    "Cold OTR: Overdose Prevention Site": "Visit to overdose prevention site",
    "Meeting w/ UN Secretary-General Antonio Guterres x Mayor Mamdani": "Meeting with UN Secretary-General Antonio Guterres",
    "World Cup OTR Blitz": "World Cup stops", "World Cup Stop-by OTR": "World Cup stop", "Film Heat DTC": "Films heat safety video",
    "Taraweeh": "Taraweeh prayers", "Jummah": "Jummah prayers",
    "100 Days Press Facing Event: Take 311 Calls": "Takes 311 calls",
    "100 Days Press Facing Event: $2.1M Law Win": "Press event on $2.1 million legal win",
    "100 Days Press Facing Event: ADU": "Press event on accessory dwelling units",
    "Press Conference for Dylan": "Press conference for Dylan",
    "OTR Pick-Up: Abuelita’s Desserts": "Stop at Abuelita’s Desserts",
    "Housing OTR - Willets Point Visit": "Willets Point housing visit",
    "OTR Visit": "Unannounced visit", "Filming": "Video filming",
    "2k Race for 2-K": "2K race for 2-K", "Visit Cardi B @ MSG": "Visits Cardi B at Madison Square Garden",
    "POL 87 (2)(b) NYNJ World Cup Match, Brazil v. Morocco": "World Cup match, Brazil v. Morocco",
    "Press Conference: SPEED": "Press conference: SPEED",
    "Press Conference: ANCP Morningside Co-Op/ Homeownership": "Press conference: Morningside co-op and homeownership",
    "Knicks OTR & Gaggle": "Knicks stop and press gaggle", "City Store Visit": "City Store visit",
    "100 Day Address": "100-day address", "Meeting with Jamie Dimon of JPMorgan Chase & Co": "Meeting with Jamie Dimon of JPMorgan Chase",
    "2nd Stop: BAYO Mural Visit with Michael Brun (to film": "BAYO mural visit with Michael Brun",
    "100 Days Press Facing Event: Bellevue Outposted Therapeutic Housing Unit Opening": "Bellevue outposted therapeutic housing unit opening",
}
WORDS = [(r"^100 Days Press( Facing)? Event: ", "Press event: "), (r"^(Last Week of 100 Days|Midnight Worker Blitz|Earth Day Event): ", ""), (r"\[[^\]]*\]\s*", ""),
         (r"^OTR (?=[A-Z])", ""), (r"\s*OTR( Blitz)?\b", ""), (r"\bw/\s*", "with "), (r"\bFL\b", "first lady"), (r"\bCM\b", "Council Member"),
         (r"\bAM(?= [A-Z][a-z])", "Assembly Member"), (r"\bPC\b", "Commissioner"), (r" x Mayor Mamdani", " meeting"), (r"\s*\(to film.*$", ""),
         (r"Annoucement", "Announcement"), (r"\bVisi$", "Visit"), (r"Press Co$", "Press Conference"), (r"\bIn$", "Interview"), (r"^Film (?=[A-Z])", "Films "),
         (r"^1st Stop ", ""), (r"\bWC\b", "World Cup"), (r"\bBK\b", "Brooklyn"), (r"\bPress Conference\b", "press conference")]

def title(t):
    t = re.sub(r"\s+", " ", t.replace("'", "’")).strip()
    out = RETITLE.get(t)
    if out is None:
        out = t
        for a, b in WORDS:
            out = re.sub(a, b, out)
        if out.startswith("Swearing-in of Co-Chief Chaplains"):  # cut off in the calendar
            out = "Swearing-in of co-chief chaplains"
    out = re.sub(r"\s+", " ", out).strip(" :-")
    return out[:1].upper() + out[1:]

NAMES = {  # calendar and press schedule spell the same places differently
    "Fire Department of New York Headquarters": "FDNY Headquarters", "9 Metrotech Center S": "FDNY Headquarters",
    "NYC Health + Hospitals/Elmhurst": "NYC Health + Hospitals/Elmhurst",
    "Christian Cultural Center - Brooklyn Campus": "Christian Cultural Center",
    "BK Public Library Cortelyou Branch": "Brooklyn Public Library, Cortelyou branch",
    "Surrogate’s Court | New York County": "Surrogate’s Court", "Marriott Marquis": "Marriott Marquis",
    "BKN02 GARAGE": "Sanitation garage, 465 Hamilton Ave", "Win": "Win shelter, 325 E 104th St", "CBS": "CBS studios",
    "Riverside Dr": "Riverside Drive and West 89th Street", "E. 157th St. and W. 161st St.": "Macombs Dam Park",
    "Hall of Science": "New York Hall of Science", "NYPL": "New York Public Library, 476 5th Ave", "156 W 16": "156 W 16th St",
    "Hall of Science, Viscusi Hall": "New York Hall of Science", "2900 Southern Blvd": "Bronx Park, 2900 Southern Blvd",
    "St. John’s House II - 355 E 165th St Bronx": "355 E 165th St", "Masjid Islamic Unity _Cultural Center": "Masjid Islamic Unity Cultural Center",
    "75th St _37th Rd": "75th St & 37th Rd", "1 Centre St": "David N. Dinkins Municipal Building", 
}

# The calendar project had these in the wrong place until Dec. 24, 2026.
FIX = {"Herbert Von King Park": (-73.94676, 40.68922), "350 6th Ave": (-74.00041, 40.73198), "690 Brook Ave": (-73.91337, 40.81768)}

# Rough town centers, for the distance and direction shown beside the map.
AWAY = {"Albany": (-73.7562, 42.6526), "White House, Washington": (-77.0365, 38.8977), "Harrison, N.J.": (-74.1502, 40.7368),
        "East Rutherford, N.J.": (-74.0745, 40.8135), "San Juan, Puerto Rico": (-66.1057, 18.4655), "Pleasantville, N.Y.": (-73.7926, 41.1329),
        "Marlboro Township, N.J.": (-74.2463, 40.3153)}
def away(lon, lat):
    """Miles and compass bearing from City Hall."""
    a1, o1, a2, o2 = map(math.radians, (40.71274, -74.00602, lat, lon)); d = o2 - o1
    mi = 3958.8 * math.acos(math.sin(a1) * math.sin(a2) + math.cos(a1) * math.cos(a2) * math.cos(d))
    turn = math.degrees(math.atan2(math.sin(d) * math.cos(a2), math.cos(a1) * math.sin(a2) - math.sin(a1) * math.cos(a2) * math.cos(d))) % 360
    return {"mi": round(mi) if mi < 100 else int(round(mi / 5) * 5) if mi < 1000 else int(round(mi / 100) * 100), "dir": round(turn)}

rows, skipped = [], []
for d in S["days"]:
    link = {}
    for u, hits in MATCH.items():
        if u in BYURL and BYURL[u].get("iso_date") == d["date"]:
            for h in hits:
                link[(h["s"], h["t"])] = u
    for e in d["ev"]:
        if e.get("dup") or e["p"] not in ("o", "a"):
            continue
        if SKIP.match(e["t"]):
            skipped.append(e["t"]); continue
        p = S["meta"]["places"][e["pi"]]
        name = p["n"]
        head = name.split(",")[0].strip()
        if p["k"] == "o" and head and not re.fullmatch(r"\d+", head):
            m = re.match(r"(.+?) (?=\d[\d-]* [A-Z0-9])", head)  # "Pier 86 ..." and "Venue 12 Street" -> venue only
            name = m[1] if m and len(m[1]) > 8 else head
        name = NAMES.get(name, NAMES.get(head, name))
        name = re.sub(r"(?<=[a-z.]) (Bronx|Brooklyn)$", "", name) if re.match(r"\d", name) else name
        if name in FIX:
            p = {**p, "x": FIX[name][0], "y": FIX[name][1]}
        rows.append(dict(d=d["date"], m=e["s"], t=title(e["t"]), n=name, a=p["n"], x=p.get("x"), y=p.get("y"),
                         s="cal", b=p["b"], l=d["pdf"], u=link.get((e["s"], e["t"])), ap=False))
for r in STOPS:
    rows.append(dict(d=r["date"], m=r["min"], t=r["title"], n=r["place"], a=r["address"], x=r["lon"], y=r["lat"],
                     s=r["source"], l=None, u=r.get("url"), ap=r.get("approx", False), w=r.get("web")))
    if r.get("center"): AWAY.setdefault(r["place"], r["center"])  # an out-of-town stop added by visits/update.py
rows.sort(key=lambda r: (r["d"], r["m"] if r["m"] is not None else 1500))

# Neighborhood and borough come from the point itself, not from anyone's label.
nta = json.load(urllib.request.urlopen(urllib.request.Request(
    "https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?$limit=400", headers={"User-Agent": "map-build"}), timeout=60))
A = [(shape(f["geometry"]), f["properties"]) for f in nta["features"]]
def area(x, y):
    p = Point(x, y)
    g, q = min(A, key=lambda a: a[0].distance(p))
    if g.distance(p) > 0.004:
        raise SystemExit(f"point {x},{y} is not in the city")
    return q["ntaname"].replace("'", "’"), q["boroname"]

# Same spot under two names or two sources = one place on the map.
places, where = [], []
def meters(a, b):
    return math.hypot((a["x"] - b["x"]) * 84400, (a["y"] - b["y"]) * 111000)
key = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
for r in rows:
    hit = None
    for i, p in enumerate(places):
        if r["x"] is None or p["x"] is None:
            if r["x"] is None and p["x"] is None and p["n"] == r["n"]: hit = i
        elif (key(p["n"]) == key(r["n"]) and meters(p, r) < 400) or (meters(p, r) < 12 and not r["ap"] and not p["ap"]):
            hit = i
        if hit is not None: break
    if hit is None:
        h, b = area(r["x"], r["y"]) if r["x"] is not None else ("", "")
        places.append(dict(n=r["n"], a=r["a"], h=h, b=b, x=r["x"], y=r["y"], ap=r["ap"], names=[]))
        hit = len(places) - 1
    places[hit]["names"].append(r["n"])
    where.append(hit)
for r, i in zip(rows, where):  # the calendar project's own borough must agree with the point (Rikers has a Queens address but is in the Bronx)
    if r.get("b") and r["b"] != places[i]["b"] and places[i]["h"] != "Rikers Island":
        raise SystemExit(f"borough mismatch: {r}")
for p in places:  # prefer a venue's name to a bare address
    c = Counter(p.pop("names"))
    p["alts"] = list(c)
    p["n"] = sorted(c, key=lambda n: (bool(re.match(r"\d", n)), -c[n], len(n)))[0]

visits = []
for r, i in zip(rows, where):
    last = visits[-1] if visits else None
    if last and last["d"] == r["d"] and last["p"] == i:  # back-to-back entries at one place are one stop
        if r["t"] not in last["t"]: last["t"].append(r["t"])
        if r["u"] and "x" not in last: last["u"] = r["u"]
        continue
    visits.append(dict(d=r["d"], m=r["m"], p=i, t=[r["t"]], s=r["s"], l=r["l"], u=r["u"], w=r.get("w") and {"u": r["w"]["url"], "n": r["w"]["outlet"]}))
for v in visits:
    u = v.pop("u")
    if u in BYURL:
        it = BYURL[u]
        v["x"] = {"u": u, "t": it["title"], "k": "Video" if "youtu" in u else "Transcript" if re.search("transcript|remarks", it["title"], re.I) else "Release"}
    for k in ("l", "m", "w"):
        if v[k] is None: del v[k]
seen = Counter()
for p in places:
    s = re.sub(r"[^a-z0-9]+", "-", p["n"].lower()).strip("-"); seen[s] += 1
    p["id"] = s if seen[s] == 1 else f"{s}-{seen[s]}"
    p["a"] = " ".join(dict.fromkeys([p["a"] or "", *p.pop("alts")])).strip()
    if p["x"] is None:
        del p["x"], p["y"]
        if p["n"] not in AWAY: raise SystemExit(f"{p['n']} is outside the city; give its rough center")
        p["away"] = away(*AWAY[p["n"]])
    else: p["x"], p["y"] = round(p["x"], 5), round(p["y"], 5)
    if not p["ap"]: del p["ap"]
out = {"from": visits[0]["d"], "to": visits[-1]["d"], "coverage": {"unplaced": UNPLACED, "through": CHECKED["through"]}, "places": places, "visits": visits}
json.dump(out, open("data/visits.json", "w"), ensure_ascii=False, separators=(",", ":"))
print(len(rows), "entries ->", len(visits), "stops at", len(places), "places; skipped", len(skipped), skipped)
print(Counter(v["s"] for v in visits), "with transcript:", sum("x" in v for v in visits))
print(Counter(p["b"] for p in places), Counter(v["d"][:7] for v in visits))
