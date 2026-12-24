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
  let HEAT = false;    // heat map instead of dots
  let AWAY = [];       // places outside the city, in the order he first went
  let PEAK = null;     // the hottest spot for the current search, so colors keep their meaning while playing
  let PENDING = null;  // a visit to show once loaded

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘']/g, "").replace(/[^a-z0-9$]+/g, " ").trim();
  const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
  const nice = (day) => { const d = new Date(day * 864e5); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}` + (D && D.from.slice(0, 4) !== D.to.slice(0, 4) ? `, ${d.getUTCFullYear()}` : ""); };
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
        drawAway();
        drawMap();
        attach();
        const p = new URLSearchParams(location.search);
        if (p.get("view") === "places") {
          $("#pl-q").value = p.get("pq") || "";
          BORO = [...BOROS, "away"].includes(p.get("boro")) ? p.get("boro") : null;
          const k = D.places.findIndex((x) => x.id === p.get("place"));
          PLACE = k >= 0 ? k : null;
          HEAT = p.get("map") === "heat";
        }
        setMode();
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
      `${nice(utc(D.from))} to ${nice(LAST)}${D.from.slice(0, 4) === D.to.slice(0, 4) ? ", " + D.to.slice(0, 4) : ""}. March through June 2026 is the fullest stretch, from the mayor’s own calendar. ` +
      `Other months rely on press schedules and transcripts, and about ${c.unplaced} in-person events announced in those months gave no usable address, so they are not shown.` +
      (c.through ? ` Press schedules checked through ${nice(utc(c.through))}.` : "");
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
    sizeAway(n);
    drawHeat(n);
  }

  function ring(v) {
    const c = DOTS[v.p];
    if (STILL) return;
    if (!c) {
      const b = $(`#pl-away button[data-p="${v.p}"]`);
      if (b) b.animate([{ background: "#ffd23f", color: "#111311" }, { background: "transparent", color: "#f2f3ef" }], { duration: 1600, easing: "ease-out" });
      return;
    }
    const r = el("circle", { cx: c.getAttribute("cx"), cy: c.getAttribute("cy"), r: 5 * unit() });
    const a = r.animate(
      [{ r: `${5 * unit()}px`, opacity: 0.95 }, { r: `${30 * unit()}px`, opacity: 0 }],
      { duration: 1100, easing: "cubic-bezier(.15,.6,.3,1)" });
    a.onfinish = () => r.remove();
    $("#pl-map .pl-rings").append(r);
  }

  // ---- places outside the city, listed beside the map with distance and direction ----
  function drawAway() {
    AWAY = [...new Set(V.filter((v) => v.place.x == null).map((v) => v.p))];
    $("#pl-away").innerHTML = `<span class="pl-away-h">Outside the city</span>` + AWAY.map((i) => {
      const p = D.places[i], a = p.away;
      return `<button type="button" data-p="${i}"><i></i><span>${esc(p.n.replace("White House, Washington", "Washington, D.C."))}</span> ` +
        `<small><b style="transform:rotate(${a.dir}deg)" aria-hidden="true">↑</b> ${a.mi.toLocaleString()} mi.</small></button>`;
    }).join("");
  }
  function sizeAway(n) {
    $$("#pl-away button").forEach((b) => {
      const i = +b.dataset.p;
      b.classList.toggle("on", !!n[i]);
      b.disabled = !n[i];
      b.classList.toggle("sel", i === PLACE);
      $("i", b).style.setProperty("--d", 9 + 4 * Math.sqrt(Math.max(0, n[i] - 1)) + "px");
      b.title = n[i] ? plural(n[i], "stop") : "";
    });
    $("#pl-away").classList.toggle("zoomed", VIEWBOX.w < M.w);
  }

  // ---- heat map ----
  // Each stop spreads a soft bump over the streets around it, about half a mile wide at full
  // view and tighter when zoomed in. Color runs from few stops to many.
  const RAMP = [[0, 60, 24, 14, 0], [0.06, 96, 34, 20, 150], [0.25, 190, 62, 36, 215], [0.5, 255, 106, 69, 235], [0.75, 255, 210, 63, 245], [1, 255, 250, 225, 255]];
  function heat(t) {
    for (let i = 1; i < RAMP.length; i++) if (t <= RAMP[i][0]) {
      const a = RAMP[i - 1], b = RAMP[i], k = (t - a[0]) / (b[0] - a[0]);
      return [1, 2, 3, 4].map((j) => a[j] + (b[j] - a[j]) * k);
    }
    return RAMP[RAMP.length - 1].slice(1);
  }
  let LUT = null, LAND = null;
  function drawHeat(n) {
    const cv = $("#pl-heat");
    if (!HEAT) return;
    const W = 220, H = Math.round(W * M.h / M.w), cell = VIEWBOX.w / W;
    const sig = 13 * Math.sqrt(VIEWBOX.w / M.w), two = 2 * sig * sig, reach = sig * 3;
    const pts = DOTS.map((c, i) => (c ? [+c.getAttribute("cx"), +c.getAttribute("cy"), n[i]] : null)).filter((p) => p && p[2]);
    if (!PEAK || PEAK.hits !== HITS || PEAK.sig !== sig) {
      const all = new Map();
      HITS.forEach((v) => { if (DOTS[v.p]) all.set(v.p, (all.get(v.p) || 0) + 1); });
      const q = [...all].map(([i, k]) => [+DOTS[i].getAttribute("cx"), +DOTS[i].getAttribute("cy"), k]);
      const top = Math.max(1, ...q.map(([x, y]) => q.reduce((s, [a, b, k]) => s + k * Math.exp(-((a - x) ** 2 + (b - y) ** 2) / two), 0)));
      PEAK = { hits: HITS, sig, top: Math.max(3, top) };
    }
    const f = new Float32Array(W * H);
    pts.forEach(([x, y, k]) => {
      const cx = (x - VIEWBOX.x) / cell, cy = (y - VIEWBOX.y) / cell, r = reach / cell;
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(H - 1, Math.ceil(cy + r)); j++)
        for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(W - 1, Math.ceil(cx + r)); i++)
          f[j * W + i] += k * Math.exp(-(((i + 0.5 - cx) * cell) ** 2 + ((j + 0.5 - cy) * cell) ** 2) / two);
    });
    if (!LUT) LUT = Array.from({ length: 256 }, (_, i) => heat(i / 255));
    const small = document.createElement("canvas");
    small.width = W; small.height = H;
    const sc = small.getContext("2d"), im = sc.createImageData(W, H);
    for (let i = 0; i < f.length; i++) {
      // Compressed a little, so quieter neighborhoods stay visible beside Manhattan.
      const c = LUT[Math.min(255, Math.round(255 * (f[i] / PEAK.top) ** 0.68))];
      im.data.set(c, i * 4);
    }
    sc.putImageData(im, 0, 0);
    const px2 = Math.round(cv.clientWidth * Math.min(2, devicePixelRatio || 1)), k = px2 / VIEWBOX.w;
    if (cv.width !== px2) { cv.width = px2; cv.height = Math.round(px2 * M.h / M.w); }
    const g = cv.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, cv.width, cv.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(small, 0, 0, cv.width, cv.height);
    if (!LAND) { LAND = new Path2D(); M.areas.forEach((a) => LAND.addPath(new Path2D(a.d))); }
    g.globalCompositeOperation = "destination-in"; // keep the color on land
    g.setTransform(k, 0, 0, k, -VIEWBOX.x * k, -VIEWBOX.y * k);
    g.fill(LAND);
    // The canvas covers the map, so repeat the markers that must stay visible.
    g.globalCompositeOperation = "source-over";
    const u = unit();
    g.lineWidth = u; g.strokeStyle = "#111311"; g.fillStyle = "#f2f3ef";
    $$("#pl-map .pl-home rect").forEach((r) => { const a = 9 * u, q = [r.dataset.x - a / 2, r.dataset.y - a / 2, a, a]; g.fillRect(...q); g.strokeRect(...q); });
    const c = PLACE != null && n[PLACE] ? DOTS[PLACE] : null;
    if (c) {
      g.beginPath(); g.arc(+c.getAttribute("cx"), +c.getAttribute("cy"), +c.getAttribute("r"), 0, 7);
      g.fillStyle = "#5b86ff"; g.strokeStyle = "#f2f3ef"; g.fill(); g.stroke();
    }
  }
  function setMode() {
    $("#pl-heat").classList.toggle("hidden", !HEAT);
    $(".pl-mapside").classList.toggle("heat", HEAT);
    $$("#pl-modes button").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.m === "heat") === HEAT)));
    sizeDots();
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
    PLAYING = true;
    hold(true);
    PLACE = null;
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
    hold(false);
  }
  // The list shrinks and grows while the timeline plays. Freeze the height of the whole
  // block so the page never gets shorter and pulls the map up or down with it.
  function hold(on) {
    const g = $(".pl-grid");
    g.style.minHeight = on ? g.offsetHeight + "px" : "";
  }
  function label() {
    $("#pl-play").textContent = PLAYING ? "Pause" : D.from.slice(0, 4) === D.to.slice(0, 4) ? "Play the year" : "Play it all";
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
    if (HEAT) p.set("map", "heat");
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
    if (v.w) links.push(`Location: <a href="${esc(v.w.u)}" target="_blank" rel="noopener">${esc(v.w.n)} ↗</a>`);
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
    if (i != null && !DOTS[i]) ring({ p: i });
    if (i != null && !keepView && DOTS[i]) {
      const c = DOTS[i], x = +c.getAttribute("cx"), y = +c.getAttribute("cy");
      const h = VIEWBOX.w * M.h / M.w;
      if (x < VIEWBOX.x || x > VIEWBOX.x + VIEWBOX.w || y < VIEWBOX.y || y > VIEWBOX.y + h) {
        VIEWBOX.x = x - VIEWBOX.w / 2; VIEWBOX.y = y - h / 2; setBox();
      }
      c.parentNode.append(c);
      ring({ p: i });
    }
    if (HEAT) sizeDots();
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
    $("#pl-modes").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) { HEAT = b.dataset.m === "heat"; setMode(); writeURL(); }
    });
    $("#pl-away").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { const i = +b.dataset.p; pick(i === PLACE ? null : i); } });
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
