#!/usr/bin/env python3
"""Add the mayor's new stops from the press office's daily schedule emails.

A scheduled Claude task reads the emails and decides what each event is. This script does
the rest and refuses anything it cannot confirm: the text comes from the email connector's own
output (not from anything retyped), every announced event must be accounted for, an address must
appear word for word in the email or a transcript, and the dot must land on that street in that
borough.

  python3 visits/update.py status            what still needs reading
  python3 visits/update.py days              the events to decide on, with that day's transcripts
  python3 visits/update.py text URL          one transcript or release from the archive
  python3 visits/update.py apply FILE.json   check the decisions, add the stops, rebuild the map
"""
import glob, html, json, os, re, shutil, subprocess, sys, time, unicodedata, urllib.parse, urllib.request
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

SENDER = "NYCMayorsPressOffice@updates.cityhall.nyc.gov"
CAL = "~/Experiments/mamdani-schedules"
SKIPS = {"home": "at City Hall or Gracie Mansion", "remote": "TV, radio, phone or video", "canceled": "canceled",
         "no-location": "in person, but no usable address anywhere", "private": "a private home", "duplicate": "already on the map"}
REVISIT = 10  # days to keep looking for a transcript that names the place or matches the stop
MONTHS = "JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER".split()
ZIP = {"Manhattan": r"10[0-2]\d\d", "Bronx": r"104\d\d", "Staten Island": r"103\d\d", "Brooklyn": r"112\d\d", "Queens": r"(11[01346]\d\d)"}

TODAY = datetime.now(ZoneInfo("America/New_York")).date()
checked = json.load(open("visits/checked.json"))
stops = json.load(open("visits/stops.json"))
corpus = {i["url"]: i for i in json.load(open("data/corpus.json"))["items"]}

def flat(s):
    s = unicodedata.normalize("NFKC", s or "").replace("’", "'").replace("‘", "'")
    s = re.sub(r"[*_\"“”]", "", s)
    return re.sub(r"\s+", " ", s).strip().lower()

def emails():
    """Schedule emails that the Gmail connector returned in the last day, straight from the session logs."""
    found = {}
    def walk(o):
        if isinstance(o, dict):
            if o.get("sender") == SENDER and isinstance(o.get("plaintextBody"), str) and "id" in o:
                found[o["id"]] = o
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
        elif isinstance(o, str) and "plaintextBody" in o and o.lstrip()[:1] in "{[":
            try: walk(json.loads(o))
            except ValueError: pass
    for f in glob.glob(os.path.expanduser("~/.claude/projects/**/*.jsonl"), recursive=True):
        if time.time() - os.path.getmtime(f) > 86400: continue
        for line in open(f, errors="ignore"):
            if "plaintextBody" in line and SENDER in line:
                try: walk(json.loads(line))
                except ValueError: pass
    return found

def parse(body):
    """-> (date, [events]) from one schedule email."""
    t = re.sub(r"[*_\"“”]", "", body.replace("\xa0", " "))
    m = re.search(r"FOR\s+[A-Z]+DAY,?\s+([A-Z]+)\s+(\d{1,2}),?\s+(\d{4})", t)
    if not m or m[1] not in MONTHS: return None, []
    day = date(int(m[3]), MONTHS.index(m[1]) + 1, int(m[2])).isoformat()
    t = t.split("Photos will be available")[0].split("###")[0]
    evs, cur = [], None
    for line in t.splitlines():
        line = re.sub(r"\s+", " ", line).strip()
        h = re.match(r"(?:Approximately\s+)?(\d{1,2})(?::(\d\d))?\s*([AP])\.?M\b\.?\s*(.*)$", line, re.I)
        if h:
            mins = int(h[1]) % 12 * 60 + int(h[2] or 0) + (720 if h[3].upper() == "P" else 0)
            cur = {"id": f"{day}#{len(evs) + 1}", "min": mins, "text": line}
            evs.append(cur)
        elif cur and line:
            cur["text"] += "\n" + line
    return day, evs

def schedules():
    best = {}
    for m in emails().values():
        day, evs = parse(m["plaintextBody"])
        if day and (day not in best or int(m["internalDate"]) > best[day][0]):
            quiet = bool(re.search(r"no public (events|schedule)", flat(m["plaintextBody"])))
            best[day] = (int(m["internalDate"]), evs, quiet, m["plaintextBody"])
    return best

def due():
    d, out = date.fromisoformat(checked["through"]) + timedelta(1), []
    while d < TODAY:
        out.append(d.isoformat()); d += timedelta(1)
    return out

def around(day, span=2):
    a = date.fromisoformat(day)
    return [i for i in corpus.values() if i.get("source") in ("nyc.gov", "youtube", "external")
            and 0 <= (date.fromisoformat(i["iso_date"]) - a).days <= span]

def revisit():
    old = (TODAY - timedelta(REVISIT)).isoformat()
    return ([u for u in checked["unplaced"] if u["date"] >= old],
            [s for s in stops if s["source"] == "adv" and not s.get("url") and s["date"] >= old])

def status():
    d = due()
    print("Days to read:", ", ".join(d) or "none (up to date)")
    if d:
        print(f'Gmail search: from:{SENDER} subject:"PUBLIC SCHEDULE FOR MAYOR" after:'
              f'{(date.fromisoformat(d[0]) - timedelta(3)).strftime("%Y/%m/%d")}')
    a, b = revisit()
    print(f"Also looking for transcripts for {len(a)} unplaced and {len(b)} unlinked recent stops.")

def show(items):
    for i in items: print(f'    {i["iso_date"]}  {i["title"]}\n      {i["url"]}')

def days():
    got = schedules()
    for d in due():
        print(f"\n=== {d}")
        if d not in got: print("  NO EMAIL FOUND for this day"); continue
        _, evs, quiet, body = got[d]
        if not evs: print("  No timed events." + ("" if quiet else " READ THIS ONE:\n" + body[:3000]))
        for e in evs: print(f'  [{e["id"]}]', e["text"].replace("\n", "\n      "))
        if evs: print("  Archive items from then:"); show(around(d))
    a, b = revisit()
    for u in a: print(f'\n=== still unplaced [{u["id"]}]', u["text"].split("\n")[0]); show(around(u["date"]))
    for s in b: print(f'\n=== no transcript linked yet [link {s["date"]}@{s["min"]}]', s["title"], "|", s["place"]); show(around(s["date"]))

def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-build"}), timeout=60))

def on_page(url, quote):
    """True if a published page really contains the quote."""
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; map-build)"}), timeout=40)
        t = r.read().decode("utf-8", "ignore")
    except Exception:
        return False
    t = re.sub(r"(?is)<(script|style)\b(?!.*?ld\+json).*?</\1>", " ", t)
    squash = lambda s: re.sub(r"[^a-z0-9]+", "", flat(html.unescape(html.unescape(s))))
    return len(squash(quote)) > 20 and squash(quote) in squash(re.sub(r"<[^>]+>", " ", t))

SUFFIX = {"street": "st", "avenue": "ave", "av": "ave", "road": "rd", "boulevard": "blvd", "place": "pl", "drive": "dr", "parkway": "pkwy",
          "lane": "ln", "square": "sq", "plaza": "plz", "east": "e", "west": "w", "north": "n", "south": "s", "saint": "st", "fifth": "5", "first": "1",
          "second": "2", "third": "3", "fourth": "4", "sixth": "6", "seventh": "7", "eighth": "8", "ninth": "9", "tenth": "10", "expressway": "expy"}
def street(s):
    w = re.sub(r"[^a-z0-9 ]", " ", s.lower()).split()
    return " ".join(SUFFIX.get(x, x) for x in (re.sub(r"^(\d+)(st|nd|rd|th)$", r"\1", x) for x in w))

def boro_of(address):
    z = re.search(r"\b(1[01]\d{3})\b(?!.*\b1[01]\d{3}\b)", address)
    if z:
        for b, p in ZIP.items():
            if re.fullmatch(p, z[1]): return b, z[1]
    for b in ZIP:
        if re.search(rf"\b{b}\b", address, re.I): return b, None
    if re.search(r"\bNew York, N\.?Y", address): return "Manhattan", None
    return None, None

def corner(a, b, boro):
    """Where two streets cross, from the city's street centerline."""
    code = {"Manhattan": 1, "Bronx": 2, "Brooklyn": 3, "Queens": 4, "Staten Island": 5}[boro]
    ends = []
    for s in (a, b):
        k = street(s).split()
        core = max((w for w in k if w not in set(SUFFIX.values()) - {"1", "2", "3", "4", "5", "6", "7", "8", "9", "10"}), key=len, default="")
        if not core: return None
        q = urllib.parse.urlencode({"$select": "full_street_name,the_geom", "$limit": 5000,
                                    "$where": f"boroughcode='{code}' AND upper(full_street_name) like '%{core.upper()}%'"})
        pts = set()
        for r in get("https://data.cityofnewyork.us/resource/inkn-q76z.json?" + q):
            if street(r["full_street_name"]) != " ".join(k): continue
            g = r["the_geom"]["coordinates"]
            for line in (g if isinstance(g[0][0], list) else [g]):
                pts |= {(round(p[0], 5), round(p[1], 5)) for p in (line[0], line[-1])}
        ends.append(pts)
    both = sorted(ends[0] & ends[1])
    if not both or max(p[0] for p in both) - min(p[0] for p in both) > .001 or max(p[1] for p in both) - min(p[1] for p in both) > .001: return None
    return round(sum(p[0] for p in both) / len(both), 5), round(sum(p[1] for p in both) / len(both), 5), False

def locate(address, place):
    """-> (lon, lat, approximate) or an error message."""
    address = re.sub(r"^One (?=[A-Z])", "1 ", address)
    for s in stops:  # a spot already on the map keeps its spot
        num = re.match(r"\d[\d-]*\s", address)
        same = num and s["lon"] and street(s["address"].split(",")[0]) == street(address.split(",")[0]) and boro_of(s["address"])[0] == boro_of(address)[0]
        if s["lon"] and (same or (not num and flat(s["place"]) == flat(place))):
            return s["lon"], s["lat"], s.get("approx", False)
    boro, zipc = boro_of(address)
    if not boro: return "the address needs a ZIP code or a borough"
    num = re.search(r"(?:^|, )(\d[\d-]*) ([^,]+)", address)
    if num:
        r = get("https://geosearch.planninglabs.nyc/v2/search?" + urllib.parse.urlencode({"text": f"{num[1]} {num[2]}, {boro}, NY {zipc or ''}", "size": 5}))
        for f in r["features"]:
            p = f["properties"]
            if (p.get("housenumber", "").replace("-", "") == num[1].replace("-", "") and p.get("borough") == boro
                    and street(num[2]).startswith(street(p.get("street", "?"))) and (not zipc or p.get("postalcode") == zipc)):
                x, y = f["geometry"]["coordinates"]
                return round(x, 5), round(y, 5), False
        return f"GeoSearch has no {num[1]} {num[2]} in {boro} {zipc or ''}"
    m = re.match(r"(.+?) (?:&|and|at) ([^,]+)", address)
    if m:
        return corner(m[1], m[2], boro) or f"those streets do not cross at one spot in {boro}"
    q = urllib.parse.urlencode({"$where": "upper(signname)='" + place.replace("’", "'").replace("'", "''").upper() + "'", "$select": "signname,borough,multipolygon"})
    parks = [p for p in get("https://data.cityofnewyork.us/resource/enfh-gkve.json?" + q) if {"M": "Manhattan", "B": "Brooklyn", "Q": "Queens", "X": "Bronx", "R": "Staten Island"}[p["borough"]] == boro]
    if len(parks) == 1:
        from shapely.geometry import shape
        c = shape(parks[0]["multipolygon"]).representative_point()
        return round(c.x, 5), round(c.y, 5), True
    return "no house number, street corner or park by that name"

def apply(path):
    ask = json.load(open(path)); got = schedules(); bad = []
    todo = {}
    for d in due():
        if d in got:
            if not got[d][1] and not got[d][2] and d not in ask.get("quiet", []): bad.append(f"{d}: no events found, and the email does not say there are none; read it and list the day under quiet")
            todo.update({e["id"]: {**e, "date": d} for e in got[d][1]})
    missing = [d for d in due() if d not in got]
    if sorted(missing) != sorted(ask.get("missing", [])): bad.append(f"days with no email are {missing}; search again, then list them under missing")
    old = {u["id"]: u for u in checked["unplaced"]}
    dec = ask.get("events", {})
    bad += [f"{i}: not decided" for i in todo if i not in dec]
    bad += [f"{i}: no such event" for i in dec if i not in todo and i not in old]
    new, unplaced = [], []
    for i, d in dec.items():
        e = todo.get(i) or old.get(i)
        if not e: continue
        if "skip" in d:
            if d["skip"] not in SKIPS: bad.append(f"{i}: skip must be one of {list(SKIPS)}")
            if d["skip"] == "no-location" and i in todo: unplaced.append({k: e[k] for k in ("id", "date", "min", "text")})
            continue
        t, place, addr, url, quote = (d.get(k, "") for k in ("title", "place", "address", "url", "quote"))
        err = lambda m: bad.append(f"{i}: {m}")
        if not 8 <= len(t) <= 90 or not 3 <= len(place) <= 60: err("needs a title (8-90 characters) and a place name (3-60)")
        if re.search(r"['\"]", t + place): err("use curly quotes in the title and place")
        if re.search(r"city hall|gracie mansion", flat(place)): err("City Hall and Gracie Mansion are not stops; use skip: home")
        it = corpus.get(url)
        if url and (not it or not 0 <= (date.fromisoformat(it["iso_date"]) - date.fromisoformat(e["date"])).days <= 3): err("url is not an archive item from that day"); it = None
        source_text = flat(e["text"])
        if quote:
            if not it or flat(quote) not in flat(it["text"]): err("quote is not word for word in that archive item")
            source_text += " " + flat(quote)
        web = d.get("web")  # a news story or organizer's page that says where it happened
        if web:
            if not all(web.get(k) for k in ("url", "outlet", "quote")): err("web needs url, outlet and quote"); continue
            if not on_page(web["url"], web["quote"]): err("the web quote is not word for word on that page, or the page will not open"); continue
            source_text += " " + flat(web["quote"])
        if web and addr and flat(addr) not in source_text and not d.get("address_from"): err('address is not in the quote; say which page prints it in "address_from"')
        if not web and flat(addr) not in source_text: err("address is not word for word in the email or the quote")
        if flat(place) not in source_text and not d.get("known_as"): err('place is not in the email or the quote; if the name comes from elsewhere, say where in "known_as"')
        if d.get("outside"):
            if boro_of(addr)[0]: err("that address is in the city")
            c = d["outside"]
            if not (isinstance(c, list) and len(c) == 2 and -180 < c[0] < -60 and 15 < c[1] < 72 or c is True and any(o["place"] == place and o["lon"] is None for o in stops)):
                err("outside must be the town's rough center, [longitude, latitude], or true if that same place is already listed")
            spot = (None, None, False)
        else:
            spot = locate(addr, place)
            if isinstance(spot, str): err(spot + "; fix it or use skip: no-location"); continue
        s = {"date": e["date"], "min": e["min"], "title": t, "place": place, "address": addr, "lon": spot[0], "lat": spot[1], "source": "adv"}
        if url: s["url"] = url
        if quote: s["quote"] = quote
        if web: s["web"] = {k: web[k] for k in ("url", "outlet", "quote")}
        if spot[2]: s["approx"] = True
        if isinstance(d.get("outside"), list): s["center"] = d["outside"]
        if any(o["date"] == s["date"] and flat(o["place"]) == flat(place) and o["min"] == s["min"] for o in stops): err("already on the map")
        new.append((i, s))
    for k, url in ask.get("links", {}).items():
        day, m = k.split("@"); it = corpus.get(url)
        hit = [s for s in stops if s["date"] == day and str(s["min"]) == m and not s.get("url")]
        if len(hit) != 1 or not it or not 0 <= (date.fromisoformat(it["iso_date"]) - date.fromisoformat(day)).days <= 3: bad.append(f"link {k}: no such stop or archive item")
        else: hit[0]["url"] = url
    if bad: sys.exit("NOTHING CHANGED. Fix these:\n  " + "\n  ".join(bad))

    keep = {f: open(f).read() for f in ("visits/stops.json", "visits/checked.json", "data/visits.json")}
    before = json.loads(keep["data/visits.json"])
    placed = {i for i, _ in new}
    checked["unplaced"] = [u for u in checked["unplaced"] if u["id"] not in placed] + unplaced
    checked["missing"] += missing
    if due(): checked["through"] = due()[-1]
    out = sorted(stops + [s for _, s in new], key=lambda s: (s["date"], s["min"] if s["min"] is not None else 1500))
    json.dump(out, open("visits/stops.json", "w"), ensure_ascii=False, indent=0)
    json.dump(checked, open("visits/checked.json", "w"), ensure_ascii=False, indent=1)
    r = subprocess.run([sys.executable, "visits/build_visits.py", CAL], capture_output=True, text=True, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
    after = json.load(open("data/visits.json"))
    names = lambda d: {(v["d"], v.get("m"), t) for v in d["visits"] for t in v["t"]}
    lost, gained = names(before) - names(after), names(after) - names(before)
    if r.returncode or lost or len(gained) != len(new):
        for f, t in keep.items(): open(f, "w").write(t)
        sys.exit(f"NOTHING CHANGED. The rebuilt map did not check out: lost {sorted(lost, key=str)}, gained {len(gained)} of {len(new)}\n{r.stderr[-1500:]}")
    print(f'OK. Added {len(new)}, linked {len(ask.get("links", {}))}, unplaced {len(unplaced)}, no email {len(missing)}. '
          f'Now {len(after["visits"])} stops at {len(after["places"])} places, checked through {checked["through"]}.')
    for _, s in new: print(f'  {s["date"]} {s["place"]} ({s["lon"]}, {s["lat"]})')

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "text": print(corpus[sys.argv[2]]["title"], "\n", corpus[sys.argv[2]]["text"][:12000])
    elif cmd == "apply": apply(sys.argv[2])
    else: {"status": status, "days": days}[cmd]()
