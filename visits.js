/* "Where he's been" — every stop outside City Hall and Gracie Mansion that can be put
   on a map. Data: data/visits.json (visits/build_visits.py) and data/visits_map.json
   (visits/build_map.py). Loaded the first time the tab opens. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const NS = "http://www.w3.org/2000/svg";
  const BOROS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
  const MON = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  const SRC = { cal: "Mayor’s calendar", adv: "Press schedule", txt: "Transcript or release" };
  const SECONDS = 45; // length of a full play-through at normal speed
  const LIST_PAGE = 60;
  const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let D = null, M = null, LOADING = null;
  let V = [];          // all visits, oldest first
  let HITS = [];       // visits that pass the search and borough filters
  let BORO = null;     // borough filter, "away", or null
  let PLACE = null;    // selected place index
  let DAY = 0, LAST = 0; // the day the timeline sits on; the last day
  let PLAYING = false, RAF = 0, PREV = 0, SPEED = 1;
  let SHOWN = LIST_PAGE;
  let VIEWBOX = null;  // {x, y, w} of the map window
  let DOTS = [];       // place index -> circle
  let PENDING = null;  // a visit to show once loaded

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘']/g, "").replace(/[^a-z0-9$]+/g, " ").trim();
  const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
  const nice = (day) => { const d = new Date(day * 864e5); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const clock = (m) => {
    if (m == null) return "";
    const h = Math.floor(m / 60) % 24, mm = m % 60;
    if (!mm && h === 12) return "noon";
    return ((h % 12) || 12) + (mm ? ":" + String(mm).padStart(2, "0") : "") + (h < 12 ? " a.m." : " p.m.");
  };
  const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

  document.addEventListener("vc:viewchange", (e) => {
    if (e.detail !== "places") return pause();
    if (D) setTimeout(() => { setBox(); writeURL(); }); else load();
  });
  // app.js sends this when someone clicks "On the map" beside a transcript.
  document.addEventListener("vc:showvisit", (e) => {
    PENDING = e.detail;
    if (D) showPending();
  });

  function load() {
    if (D || LOADING) return LOADING;
    const day = "?v=" + new Date().toISOString().slice(0, 10);
    const get = (u) => fetch(u + day).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    LOADING = Promise.all([get("data/visits.json"), get("data/visits_map.json")])
      .then(([d, m]) => {
        M = m;
        D = d;
        V = d.visits.map((v, i) => {
          const p = d.places[v.p];
          const x = { ...v, i, place: p, day: utc(v.d) };
          x.hay = " " + fold([p.n, p.a, p.h, p.b, v.t.join(" "), v.x ? v.x.t : ""].join(" ")) + " ";
          return x;
        });
        DAY = LAST = utc(d.to);
        coverage();
        drawMap();
        attach();
        const p = new URLSearchParams(location.search);
        if (p.get("view") === "places") {
          $("#pl-q").value = p.get("pq") || "";
          BORO = [...BOROS, "away"].includes(p.get("boro")) ? p.get("boro") : null;
          const k = D.places.findIndex((x) => x.id === p.get("place"));
          PLACE = k >= 0 ? k : null;
        }
        run();
        showPending();
      })
      .catch((err) => {
        LOADING = null;
        $("#pl-summary").textContent = `Could not load the map (${err.message}). Open the tab again to retry.`;
      });
    return LOADING;
  }

  function coverage() {
    const c = D.coverage;
    $("#pl-coverage").innerHTML =
      `<strong>${plural(V.length, "stop")}</strong> at <strong>${plural(D.places.length, "place")}</strong>, ` +
      `${nice(utc(D.from))} to ${nice(LAST)}, 2026. March through June is the fullest stretch, from the mayor’s own calendar. ` +
      `Other months rely on press schedules and transcripts, and about ${c.unplaced} in-person events announced in those months gave no usable address, so they are not shown.`;
  }

  // ---- map ----
  const px = (p) => [(p.x - M.proj.minx) * M.proj.k * M.proj.scale, (M.proj.maxy - p.y) * M.proj.scale];
  const el = (tag, at) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); return n; };

  function drawMap() {
    const svg = $("#pl-map");
    svg.innerHTML = "";
    const land = el("g", { class: "pl-land" });
    M.areas.forEach((a) => {
      const n = el("path", { d: a.d, class: a.r ? "" : "pl-open" });
      const t = el("title", {}); t.textContent = a.n; n.append(t);
      land.append(n);
    });
    svg.append(land);
    const home = el("g", { class: "pl-home" });
    [["City Hall", 40.71274, -74.00602], ["Gracie Mansion", 40.77612, -73.94305]].forEach(([n, y, x]) => {
      const [a, b] = px({ x, y });
      const r = el("rect", { "data-x": a, "data-y": b });
      const t = el("title", {}); t.textContent = `${n} (stops here are not counted)`; r.append(t);
      home.append(r);
    });
    svg.append(el("g", { class: "pl-rings" }));
    const g = el("g", { class: "pl-dots" });
    DOTS = D.places.map((p, i) => {
      if (p.x == null) return null;
      const [x, y] = px(p);
      const c = el("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 0, "data-p": i });
      g.append(c);
      return c;
    });
    svg.append(g, home); // the two home markers stay visible above the dots around them
    VIEWBOX = { x: 0, y: 0, w: M.w };
    setBox();
  }

  function setBox() {
    const h = VIEWBOX.w * M.h / M.w;
    VIEWBOX.w = Math.min(M.w, Math.max(60, VIEWBOX.w));
    VIEWBOX.x = Math.min(M.w - VIEWBOX.w, Math.max(0, VIEWBOX.x));
    VIEWBOX.y = Math.min(M.h - h, Math.max(0, VIEWBOX.y));
    $("#pl-map").setAttribute("viewBox", `${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.w} ${h}`);
    const s = unit();
    $$("#pl-map .pl-home rect").forEach((r) => {
      const a = 9 * s;
      r.setAttribute("x", r.dataset.x - a / 2); r.setAttribute("y", r.dataset.y - a / 2);
      r.setAttribute("width", a); r.setAttribute("height", a);
    });
    sizeDots();
    $("#pl-out").disabled = VIEWBOX.w >= M.w;
    $("#pl-in").disabled = VIEWBOX.w <= 60;
  }
  // Map units per screen pixel, so dots keep their size on screen at any zoom.
  const unit = () => VIEWBOX.w / ($("#pl-map").clientWidth || 640);

  function zoom(f, cx, cy) {
    const w = Math.min(M.w, Math.max(60, VIEWBOX.w * f)), k = w / VIEWBOX.w;
    if (cx == null) { cx = VIEWBOX.x + VIEWBOX.w / 2; cy = VIEWBOX.y + VIEWBOX.w * M.h / M.w / 2; }
    VIEWBOX = { w, x: cx - (cx - VIEWBOX.x) * k, y: cy - (cy - VIEWBOX.y) * k };
    setBox();
  }

  // Number of matching visits at each place up to the current day.
  function tally() {
    const n = new Array(D.places.length).fill(0);
    HITS.forEach((v) => { if (v.day <= DAY) n[v.p]++; });
    return n;
  }
  function sizeDots() {
    if (!D) return;
    const n = tally(), s = unit(), base = ($("#pl-map").clientWidth || 640) < 480 ? 3.6 : 4.6;
    DOTS.forEach((c, i) => {
      if (!c) return;
      c.setAttribute("r", n[i] ? ((base + 2.2 * Math.sqrt(n[i] - 1)) * s).toFixed(2) : 0);
      c.classList.toggle("on", !!n[i]);
      c.classList.toggle("sel", i === PLACE);
    });
  }

  function ring(v) {
    const c = DOTS[v.p];
    if (!c || STILL) return;
    const r = el("circle", { cx: c.getAttribute("cx"), cy: c.getAttribute("cy"), r: 5 * unit() });
    const a = r.animate(
      [{ r: `${5 * unit()}px`, opacity: 0.95 }, { r: `${30 * unit()}px`, opacity: 0 }],
      { duration: 1100, easing: "cubic-bezier(.15,.6,.3,1)" });
    a.onfinish = () => r.remove();
    $("#pl-map .pl-rings").append(r);
  }

  // ---- timeline ----
  function setDay(day, pop) {
    const before = DAY;
    DAY = Math.max(utc(D.from), Math.min(LAST, day));
    const fresh = pop ? HITS.filter((v) => v.day > before && v.day <= DAY) : [];
    sizeDots();
    fresh.forEach(ring);
    const sofar = HITS.filter((v) => v.day <= DAY);
    $("#pl-day").textContent = nice(DAY);
    $("#pl-count").textContent = plural(sofar.length, "stop") + " so far";
    const range = $("#pl-range");
    range.value = DAY;
    range.setAttribute("aria-valuetext", `${nice(DAY)}, ${plural(sofar.length, "stop")} so far`);
    const now = fresh.length ? fresh[fresh.length - 1] : sofar[sofar.length - 1];
    $("#pl-now").textContent = now ? `${nice(now.day)}: ${now.t[0]}, ${now.place.n}` : "";
    if (pop && fresh.length) {
      // Bring newly placed dots to the front.
      fresh.forEach((v) => { const c = DOTS[v.p]; if (c) c.parentNode.append(c); });
      renderList();
    }
  }

  function play() {
    if (PLAYING) return pause();
    const start = HITS.length ? HITS[0].day : utc(D.from);
    if (DAY >= LAST) { DAY = Math.max(utc(D.from), start) - 1; }
    PLACE = null;
    PLAYING = true;
    label();
    setDay(DAY);
    renderList();
    PREV = performance.now();
    let at = DAY;
    const rate = (LAST - utc(D.from)) / SECONDS / 1000; // days per millisecond
    const step = (t) => {
      if (!PLAYING) return;
      at += Math.min(250, t - PREV) * rate * SPEED;
      PREV = t;
      if (Math.floor(at) > DAY) setDay(Math.floor(at), true);
      if (DAY >= LAST) { pause(); renderList(); return; }
      RAF = requestAnimationFrame(step);
    };
    RAF = requestAnimationFrame(step);
  }
  function pause() {
    if (!PLAYING) return;
    PLAYING = false;
    cancelAnimationFrame(RAF);
    label();
    renderList();
  }
  function label() {
    $("#pl-play").textContent = PLAYING ? "Pause" : "Play the year";
    $("#pl-summary").setAttribute("aria-live", PLAYING ? "off" : "polite");
  }

  // ---- search and list ----
  function run() {
    const q = $("#pl-q").value;
    const terms = [];
    q.replace(/[“”"]([^“”"]+)[“”"]|(\S+)/g, (_, a, b) => { const t = fold(a || b); if (t) terms.push(t); return ""; });
    // Words match from their beginning, so "mosque" finds "mosques" but "rent" does not find "parent".
    HITS = V.filter((v) =>
      (!BORO || (BORO === "away" ? v.place.x == null : v.place.b === BORO)) &&
      terms.every((t) => v.hay.includes(" " + t)));
    if (PLACE != null && !HITS.some((v) => v.p === PLACE)) PLACE = null;
    SHOWN = LIST_PAGE;
    $$("#pl-boros button").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.b || null) === BORO)));
    setDay(DAY);
    renderList();
    writeURL();
  }

  function writeURL() {
    const cur = new URLSearchParams(location.search).get("view");
    if ($("#places-view").classList.contains("hidden") && cur !== "places") return;
    const p = new URLSearchParams({ view: "places" });
    if ($("#pl-q").value.trim()) p.set("pq", $("#pl-q").value.trim());
    if (BORO) p.set("boro", BORO);
    if (PLACE != null) p.set("place", D.places[PLACE].id);
    history.replaceState(null, "", "?" + p);
  }

  function renderList() {
    let rows = HITS.filter((v) => v.day <= DAY && (PLACE == null || v.p === PLACE)).reverse();
    const spots = new Set(rows.map((v) => v.p)).size;
    const parts = [];
    if (PLACE != null) {
      const p = D.places[PLACE];
      parts.push(`<strong>${esc(p.n)}</strong>${p.h ? ", " + esc(p.h) : ""}: ${plural(rows.length, "stop")} <button type="button" id="pl-all">Show all places</button>`);
    } else {
      parts.push(`${plural(rows.length, "stop")} at ${plural(spots, "place")}` + (DAY < LAST && !PLAYING ? `, through ${nice(DAY)}` : ""));
    }
    $("#pl-summary").innerHTML = parts.join("");
    const all = $("#pl-all");
    if (all) all.addEventListener("click", () => pick(null));
    const ul = $("#pl-list");
    ul.innerHTML = rows.length ? rows.slice(0, PLAYING ? 8 : SHOWN).map(row).join("")
      : PLAYING ? "" : `<li class="pl-none">No stops match. Try a neighborhood, a venue or a word like “church,” “parade” or “housing.”</li>`;
    const more = $("#pl-more");
    more.classList.toggle("hidden", PLAYING || rows.length <= SHOWN);
    more.textContent = `Show ${Math.min(LIST_PAGE, rows.length - SHOWN)} more`;
  }

  function row(v) {
    const p = v.place;
    const where = [p.h, p.b && p.b !== p.h ? p.b : ""].filter(Boolean).join(", ");
    const links = [];
    if (v.x) links.push(`<a href="${esc(v.x.u)}" target="_blank" rel="noopener">${esc(v.x.k)} ↗</a>`);
    if (v.l) links.push(`<a href="${esc(v.l)}" target="_blank" rel="noopener">Calendar page ↗</a>`);
    return `<li data-p="${v.p}"><span class="pl-when">${nice(v.day)}${v.m == null ? "" : `<br>${v.e ? "by " : ""}${clock(v.m)}`}</span>` +
      `<span class="pl-what"><button type="button" class="pl-place" data-p="${v.p}">${esc(p.n)}</button>` +
      (where ? `<span class="pl-where">${esc(where)}${p.ap ? " (dot is approximate)" : ""}</span>` : "") +
      `<span class="pl-title">${v.t.map(esc).join("; ")}</span>` +
      `<span class="pl-src">Source: ${SRC[v.s]}${links.length ? " · " + links.join(" · ") : ""}</span></span></li>`;
  }

  function pick(i, keepView) {
    pause();
    PLACE = i;
    SHOWN = LIST_PAGE;
    sizeDots();
    if (i != null && !keepView && DOTS[i]) {
      const c = DOTS[i], x = +c.getAttribute("cx"), y = +c.getAttribute("cy");
      const h = VIEWBOX.w * M.h / M.w;
      if (x < VIEWBOX.x || x > VIEWBOX.x + VIEWBOX.w || y < VIEWBOX.y || y > VIEWBOX.y + h) {
        VIEWBOX.x = x - VIEWBOX.w / 2; VIEWBOX.y = y - h / 2; setBox();
      }
      c.parentNode.append(c);
      ring({ p: i });
    }
    renderList();
    writeURL();
  }

  function showPending() {
    if (!PENDING) return;
    const url = PENDING;
    PENDING = null;
    const v = V.find((x) => x.x && x.x.u === url);
    if (!v) return;
    $("#pl-q").value = "";
    BORO = null;
    DAY = LAST;
    PLACE = v.p;
    run();
    pick(v.p);
    setTimeout(showMap);
  }
  // Bring the map on screen when a place was chosen from somewhere below or above it.
  function showMap() {
    const b = $(".pl-mapbox").getBoundingClientRect();
    if (b.top < 0 || b.top > innerHeight * 0.5) window.scrollTo({ top: b.top + scrollY - 12, behavior: STILL ? "auto" : "smooth" });
  }

  // ---- controls ----
  function attach() {
    let t = 0;
    $("#pl-q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { pause(); PLACE = null; run(); }, 150); });
    $("#pl-clear").addEventListener("click", () => { $("#pl-q").value = ""; pause(); PLACE = null; BORO = null; DAY = LAST; run(); $("#pl-q").focus(); });
    $("#pl-boros").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      pause(); PLACE = null;
      BORO = b.dataset.b && b.dataset.b !== BORO ? b.dataset.b : null;
      run();
    });
    $("#pl-play").addEventListener("click", play);
    $("#pl-speed").addEventListener("click", (e) => {
      SPEED = SPEED === 1 ? 2 : SPEED === 2 ? 0.5 : 1;
      e.currentTarget.textContent = { 1: "Speed: normal", 2: "Speed: fast", 0.5: "Speed: slow" }[SPEED];
    });
    const r = $("#pl-range");
    r.min = utc(D.from); r.max = LAST;
    r.addEventListener("input", () => { const d = +r.value; pause(); setDay(d); renderList(); });
    $("#pl-more").addEventListener("click", () => { SHOWN += LIST_PAGE; renderList(); });
    $("#pl-list").addEventListener("click", (e) => { const b = e.target.closest(".pl-place"); if (b) { pick(+b.dataset.p); showMap(); } });
    $("#pl-in").addEventListener("click", () => zoom(0.55));
    $("#pl-out").addEventListener("click", () => zoom(1 / 0.55));
    $("#pl-reset").addEventListener("click", () => { VIEWBOX = { x: 0, y: 0, w: M.w }; setBox(); });

    const svg = $("#pl-map"), tip = $("#pl-tip");
    // The nearest dot within reach of the pointer, so small and crowded dots are easy to hit.
    const near = (e, reach) => {
      const b = svg.getBoundingClientRect(), s = VIEWBOX.w / b.width;
      const x = VIEWBOX.x + (e.clientX - b.left) * s, y = VIEWBOX.y + (e.clientY - b.top) * s;
      let best = null, bd = Infinity;
      DOTS.forEach((c, i) => {
        if (!c || !c.classList.contains("on")) return;
        const d = Math.hypot(c.getAttribute("cx") - x, c.getAttribute("cy") - y) - c.getAttribute("r");
        if (d < bd) { bd = d; best = i; }
      });
      return bd <= reach * s ? best : null;
    };
    const ptrs = new Map();
    let moved = 0, gap = 0;
    const spread = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    svg.addEventListener("pointerdown", (e) => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) moved = 0;
      if (ptrs.size === 2) { gap = spread(); moved = 99; }
    });
    svg.addEventListener("pointermove", (e) => {
      const was = ptrs.get(e.pointerId);
      if (was) {
        const dx = e.clientX - was.x, dy = e.clientY - was.y;
        moved += Math.abs(dx) + Math.abs(dy);
        ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const b = svg.getBoundingClientRect(), s = VIEWBOX.w / b.width;
        if (ptrs.size === 2) {
          const [p, q] = [...ptrs.values()], g = spread();
          if (gap && g) zoom(gap / g, VIEWBOX.x + ((p.x + q.x) / 2 - b.left) * s, VIEWBOX.y + ((p.y + q.y) / 2 - b.top) * s);
          gap = g;
        } else if (moved > 5 && VIEWBOX.w < M.w) {
          if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);
          VIEWBOX.x -= dx * s; VIEWBOX.y -= dy * s; setBox();
        }
        tip.classList.add("hidden");
        return;
      }
      if (e.pointerType !== "mouse") return;
      const i = near(e, 6);
      svg.style.cursor = i == null ? "" : "pointer";
      if (i == null) { tip.classList.add("hidden"); return; }
      const n = tally()[i], b = svg.parentNode.getBoundingClientRect();
      tip.innerHTML = `<strong>${esc(D.places[i].n)}</strong><br>${plural(n, "stop")}`;
      tip.classList.remove("hidden");
      const x = e.clientX - b.left, right = x > b.width * 0.6;
      tip.style.left = right ? "auto" : x + 14 + "px";
      tip.style.right = right ? b.width - x + 14 + "px" : "auto";
      tip.style.top = e.clientY - b.top + 12 + "px";
    });
    const up = (e) => {
      const had = ptrs.delete(e.pointerId);
      if (had && e.type === "pointerup" && moved <= 5) {
        const i = near(e, e.pointerType === "mouse" ? 6 : 16);
        if (i != null) pick(i, true); else if (PLACE != null) pick(null);
      }
    };
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
    svg.addEventListener("pointerleave", () => tip.classList.add("hidden"));
    svg.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return; // plain scrolling still scrolls the page
      e.preventDefault();
      const b = svg.getBoundingClientRect(), s = VIEWBOX.w / b.width;
      zoom(Math.exp(e.deltaY * 0.01), VIEWBOX.x + (e.clientX - b.left) * s, VIEWBOX.y + (e.clientY - b.top) * s);
    }, { passive: false });
    window.addEventListener("resize", () => setBox());
  }

  if (new URLSearchParams(location.search).get("view") === "places") load();
})();
