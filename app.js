/* Mayor Mamdani transcript search — client-side */
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  const TYPE_LABEL = {
    speech: "Speech",
    press_conference: "Press conference",
    media_appearance: "Media",
    statement: "Statement",
    ceremony: "Ceremony",
    video: "Video",
    executive_order: "Executive order",
    other: "Press release",
    crime_briefing: "NYPD crime briefing",
    agency_release: "Agency press release",
    op_ed: "Op-ed",
  };


  // Where a transcript came from (shown only when it's not the default nyc.gov).
  const SOURCE_LABEL = {
    "nyc.gov": "Mayor's Office",
    npr: "NPR",
    wnyc: "WNYC",
    cspan: "C-SPAN",
    youtube: "YouTube",
    podcast: "Podcast",
    // City agencies
    nypd: "NYPD",
    fdny: "Fire (FDNY)",
    dsny: "Sanitation (DSNY)",
    hpd: "Housing Preservation & Development",
    dep: "Environmental Protection (DEP)",
    dca: "Consumer & Worker Protection (DCWP)",
    acs: "Children's Services (ACS)",
    dcas: "Citywide Administrative Services",
    doh: "Health (DOHMH)",
    dhs: "Homeless Services (DHS)",
    sbs: "Small Business Services (SBS)",
    tlc: "Taxi & Limousine (TLC)",
    immigrants: "Immigrant Affairs (MOIA)",
    mome: "Media & Entertainment (MOME)",
    dot: "Transportation (DOT)",
  };
  function sourceLabel(src) {
    return SOURCE_LABEL[src] || (src || "").toUpperCase();
  }
  // Sources that are city agencies (press releases), for grouping the filter.
  const AGENCY_SOURCES = ["nypd", "fdny", "dsny", "hpd", "dep", "dca", "acs", "dcas",
    "doh", "dhs", "sbs", "tlc", "immigrants", "mome", "dot"];
  // "City Hall" = the Mayor's own universe: his events, speeches and
  // interviews. Everything not a city agency.
  function isCityHall(src) {
    return !AGENCY_SOURCES.includes(src);
  }
  // Which sources each scope preset turns on.
  function scopeSources(scope) {
    const all = (CORPUS && CORPUS.source_counts) ? Object.keys(CORPUS.source_counts) : [];
    if (scope === "admin") return all;
    if (scope === "nypd") return all.filter((s) => isCityHall(s) || s === "nypd");
    return all.filter(isCityHall); // cityhall
  }

  // How trustworthy the transcript text is.
  const RELIABILITY_LABEL = {
    official: "official transcript",
    verified: "published transcript",
    auto: "auto-caption — may contain errors",
    release: "press release — not a verbatim transcript",
  };

  // The "View on …" link label per source.
  const SOURCE_LINK_LABEL = {
    "nyc.gov": "View on nyc.gov",
    npr: "Read on NPR",
    wnyc: "Listen on WNYC",
    cspan: "Watch on C-SPAN",
    podcast: "Open transcript",
    nypd: "Read NYPD release",
  };

  // Active reliability filter (Set of values), refreshed at each search.
  let RELIABILITY_ON = null;
  // Active source/agency filter (Set of source keys), refreshed at each search.
  let SOURCE_ON = null;

  // Hand-picked starter topics. These map to common substrings the user is
  // likely to want to find his position on — they're not exhaustive.
  const TOPICS = [
    "rent",
    "child care",
    "housing",
    "police",
    "subway",
    "ICE",
    "schools",
    "Albany",
    "Trump",
    "Cuomo",
    "FHEPS",
    "budget",
    "homelessness",
    "Israel",
    "Gaza",
  ];

  let CORPUS = null;
  // Links to the mayor's daily calendar (the pages City & State obtained by FOIL request,
  // March to June 2026), published from the experiments repo on the same site.
  // The match file lists, for each archive item tied to a calendar entry, that entry's
  // start time and title; it was checked by hand.
  const CAL_PAGE = "/experiments/mamdani-schedules/";
  let CAL = null; // {from, to, items: {url: [{s, t}]}}
  let ONMAP = null; // data/visits.json: transcript url -> place name, for "On the map" links
  let THEMES = null; // data/topics.json: {taxonomy, months, monthly, totals, itemTopics, digest}
  let SCHED = null; // data/schedule.json: {source, caveat, stats, days}
  let TOPIC_FILTER = null; // active theme id restricting the result set, or null
  let FEATURED = null; // active featured filter: null | "tisch" | "nypd"
  let SPOTLIGHT_COUNT = 0; // # of Mayor + Commissioner Tisch co-appearances
  let BRIEFINGS_COUNT = 0; // # of NYPD crime briefings
  let VIEW = "search"; // "search" | "trends" | "schedule" | "qa"
  const PAGE_SIZE = 50; // result rows drawn at a time
  let TEXT_READY = false; // full text (corpus.json) merged into CORPUS.items
  let TEXT_LOADING = null; // in-flight promise for it
  let TEXT_WANTED = false; // a search is waiting for it
  let MS = null; // MiniSearch index, built only when "Relevance" is chosen
  let MS_LOADING = null;
  let MS_FAILED = false;
  let SHOW_MORE = null; // draws the next page of the current results
  let LAST_RESULTS = [];
  let DEBOUNCE_T = null;
  let URL_RESTORING = false; // suppress URL writes while loading params

  // ---- plain-language (semantic) search ----
  const SEM_CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
  const SEM_MIN_COS = 0.22; // absolute floor on centered cosine
  const SEM_MARGIN = 0.22; // also drop anything this far below the top hit
  const SEM_MAX_ROWS = 50;
  let MODE = "keyword"; // "keyword" | "semantic"
  let EMB = null; // {dims, count, chunks:[{i,s,e}], vecs:Int8Array}
  let EXTRACTOR = null; // transformers.js feature-extraction pipeline
  let SEM_READY = false;
  let SEM_LOADING = null; // in-flight load promise
  let SEM_SEQ = 0; // guards against out-of-order async results

  // ---- boot ----
  // The page starts from the small item list inside topics.json (titles, dates,
  // opening lines), so results show at once. The full text (corpus.json, more
  // than 11 MB) loads behind it; searching and reading wait for that if needed.
  //
  // Cache-bust by date so the browser re-fetches when a new corpus is committed.
  const DAY = "?v=" + new Date().toISOString().slice(0, 10);
  function getJSON(url) {
    return fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url.split("?")[0]} (${r.status})`);
      return r.json();
    });
  }

  const calendarReady = getJSON(CAL_PAGE + "data/transcript-matches.json")
    .then((c) => { if (c && c.items) CAL = c; })
    .catch(() => {});

  const visitsReady = getJSON("data/visits.json" + DAY)
    .then((d) => {
      ONMAP = {};
      d.visits.forEach((v) => { if (v.x) ONMAP[v.x.u] = d.places[v.p].n; });
    })
    .catch(() => {});

  getJSON("data/schedule.json" + DAY)
    .then((d) => {
      if (!d || !d.days || !d.days.length) return;
      SCHED = d;
      renderSchedule();
      $("#view-schedule").classList.remove("hidden");
    })
    .catch(() => {});

  getJSON("data/topics.json" + DAY)
    .catch(() => null)
    .then((t) => {
      THEMES = t;
      if (t && t.list) {
        CORPUS = t.list;
        applyBuildTags();
        return null;
      }
      return loadText(); // no list: fall back to loading everything first
    })
    // Calendar links are an extra on each row; don't hold the page for them.
    .then(() => Promise.race([Promise.all([calendarReady, visitsReady]), new Promise((r) => setTimeout(r, 1000))]))
    .then(start)
    .catch((err) => {
      $("#meta").textContent = "Could not load archive: " + err.message;
    });

  // Items per week, the mayor's own beside the agencies' releases.
  function drawWeeks(items) {
    const t = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
    const days = items.map((i) => t(i.iso_date)), first = Math.min(...days), last = Math.max(...days);
    const n = Math.floor((last - first) / 7) + 1, mayor = Array(n).fill(0), agency = Array(n).fill(0);
    items.forEach((i, k) => { (!isCityHall(i.source) ? agency : mayor)[Math.floor((days[k] - first) / 7)]++; });
    const top = Math.max(...mayor.map((m, k) => m + agency[k])), W = 1000, H = 100, bw = W / n;
    let bars = "", months = "";
    for (let k = 0; k < n; k++) {
      const m = mayor[k] / top * H, g = agency[k] / top * H, x = k * bw;
      const from = new Date((first + k * 7) * 864e5).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
      bars += `<g><title>Week of ${from}: ${mayor[k]} from the mayor’s office, ${agency[k]} from agencies</title>` +
        `<rect x="${x}" y="0" width="${bw}" height="${H}" fill="transparent"/>` +
        `<rect x="${x}" y="${H - m}" width="${bw - 2.5}" height="${m}" fill="var(--sun)"/>` +
        `<rect x="${x}" y="${H - m - g}" width="${bw - 2.5}" height="${g}" fill="var(--cobalt)"/></g>`;
    }
    const names = [];
    for (let d = first; d <= last; d++) {
      const x = new Date(d * 864e5);
      if (x.getUTCDate() === 1 && x.getUTCMonth() % 3 === 0) names.push([(d - first) / (last - first + 1) * 100, x.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }) + (x.getUTCMonth() === 0 && d > first ? " " + x.getUTCFullYear() : "")]);
    }
    $("#week").innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Items published per week, up to ${top} in a week">${bars}</svg>` +
      `<div class="week-x">${names.map(([p, s]) => `<b style="left:${p.toFixed(2)}%">${s}</b>`).join("")}</div>` +
      `<figcaption><span><i style="background:var(--sun)"></i>Mayor’s office</span><span><i style="background:var(--cobalt)"></i>City agencies</span> Items per week. The busiest had ${top}.${(last - first + 1) % 7 ? " The last bar is a partial week." : ""}</figcaption>`;
  }

  function start() {
    const items = CORPUS.items.filter((i) => !i._merged);
    $("#finding").textContent =
      `${CORPUS.total.toLocaleString()} speeches, press conferences, orders and press releases from the mayor’s office and city agencies since January 1, 2026, all searchable by word.`;
    $("#strip-dates").textContent = formatRange(items);
    $("#meta").textContent = `Updated ${formatGenerated(CORPUS.generated_at)} New items are added twice a day.`;
    drawWeeks(items);
    Object.entries(CORPUS.type_counts || {}).forEach(([t, n]) => {
      const el = document.querySelector(`.count[data-count="${t}"]`);
      if (el) el.textContent = `(${n})`;
    });
    // Reliability counts (computed client-side; default missing → official).
    const relCounts = {};
    items.forEach((i) => {
      const r = i.reliability || "official";
      relCounts[r] = (relCounts[r] || 0) + 1;
    });
    Object.entries(relCounts).forEach(([r, n]) => {
      const el = document.querySelector(`.count[data-rcount="${r}"]`);
      if (el) el.textContent = `(${n})`;
    });
    const dates = items.map((i) => i.iso_date).filter(Boolean).sort();
    if (dates.length) {
      $("#from").min = $("#to").min = dates[0];
      $("#from").max = $("#to").max = dates[dates.length - 1];
    }
    BRIEFINGS_COUNT = items.filter((i) => i.type === "crime_briefing").length;
    buildTopics();
    buildSourceFilter();
    renderScopeCounts();
    attachHandlers();
    buildTrends();
    restoreFromURL();
    applyMode();
    applyView();
    if (MODE === "semantic") ensureSemantic();
    runSearch();
    // Let the first results paint before starting the big download.
    if (VIEW === "search") setTimeout(() => loadText().catch(() => {}), 50);
  }

  // Apply what build_topics.mjs worked out about each item: its themes (by
  // index), and which YouTube items repeat an official transcript. A repeat is
  // folded into the transcript's entry: hidden as a result of its own, and
  // offered there as a "Watch" link.
  function applyBuildTags() {
    ((THEMES && THEMES.itemTopics) || []).forEach((ids, i) => {
      if (CORPUS.items[i]) CORPUS.items[i]._topics = ids;
    });
    const byLink = new Map(CORPUS.items.map((it) => [it.link, it]));
    Object.entries((THEMES && THEMES.mergedVideos) || {}).forEach(([link, videoLinks]) => {
      const transcript = byLink.get(link);
      const videos = videoLinks.map((l) => byLink.get(l)).filter(Boolean);
      if (!transcript || !videos.length) return;
      transcript._videos = videos;
      videos.forEach((v) => { v._merged = true; });
    });
    countItems();
  }

  // Totals shown on the page count a merged event once.
  function countItems() {
    const types = {};
    const sources = {};
    let total = 0;
    CORPUS.items.forEach((it) => {
      if (it._merged) return;
      const src = it.source || "nyc.gov";
      total++;
      types[it.type] = (types[it.type] || 0) + 1;
      sources[src] = (sources[src] || 0) + 1;
    });
    CORPUS.total = total;
    CORPUS.type_counts = types;
    CORPUS.source_counts = sources;
  }

  // Load the full text once and merge it into the rows already on the page.
  // A failed load is forgotten, so the next search or click tries again.
  function loadText() {
    if (TEXT_LOADING) return TEXT_LOADING;
    TEXT_LOADING = getJSON("data/corpus.json" + DAY)
      .then((full) => {
        if (CORPUS) {
          const rows = new Map(CORPUS.items.map((it) => [it.link, it]));
          // corpus.json's order is the one the search vectors refer to.
          full.items = full.items.map((it) =>
            rows.has(it.link) ? Object.assign(rows.get(it.link), it) : it
          );
          CORPUS = full;
          countItems();
        } else {
          CORPUS = full;
          applyBuildTags();
        }
        TEXT_READY = true;
        tagCoAppearances();
        renderFeatured();
        if (TEXT_WANTED) {
          TEXT_WANTED = false;
          runSearch();
        }
      })
      .catch((err) => {
        TEXT_LOADING = null;
        if (TEXT_WANTED) {
          TEXT_WANTED = false;
          $("#summary").textContent =
            "Could not load the full text to search. Check your connection and try again.";
        }
        throw err;
      });
    return TEXT_LOADING;
  }

  // ---- relevance index ----
  // Which items match is decided in runSearch by reading the text directly.
  // MiniSearch only scores those matches, so it is fetched and built the first
  // time someone sorts by relevance, in small steps that keep the page usable.
  function ensureIndex() {
    if (MS_LOADING) return;
    MS_LOADING = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = "https://cdn.jsdelivr.net/npm/minisearch@7.1.0/dist/umd/index.min.js";
      el.onload = resolve;
      el.onerror = () => reject(new Error("MiniSearch did not load"));
      document.head.appendChild(el);
    })
      .then(() => {
        const ms = new MiniSearch({
          fields: ["title", "text"],
          searchOptions: {
            boost: { title: 3 },
            prefix: true,
            fuzzy: 0.1,
            combineWith: "AND",
          },
        });
        const docs = CORPUS.items.map((it, id) => ({ id, title: it.title, text: it.text || "" }));
        return ms.addAllAsync(docs, { chunkSize: 20 }).then(() => { MS = ms; });
      })
      .catch(() => { MS_FAILED = true; })
      .then(() => runSearch());
  }

  // ---- "appeared together" spotlight (Mayor + Police Commissioner Tisch) ----
  // Flags transcripts where the Mayor and Police Commissioner Jessica Tisch were
  // demonstrably at the same event. The test is deliberately conservative: a
  // passing mention of Tisch — a reporter's question, "I speak with her daily" —
  // does NOT count. An item qualifies only when (1) Tisch has her own speaking
  // turn, (2) the headline pairs the two or it's a joint statement, or (3) the
  // Mayor is present and his remarks place her at the podium. Recomputed in the
  // browser from corpus.json, so it tracks the daily refresh. See METHODOLOGY.md.
  const TISCH_RE = /\bTisch\b/i;
  const MAMDANI_RE = /\bMamdani\b/i;
  function isTischCoAppearance(it) {
    const txt = it.text || "";
    const title = it.title || "";
    if (!TISCH_RE.test(txt) && !TISCH_RE.test(title)) return false;
    // Press releases (incl. NYPD crime briefings) are written documents, not
    // evidence the two were at the same event — keep them out of "appeared
    // together" even when both are quoted in the release.
    if (it.is_press_release || it.type === "crime_briefing") return false;
    const names = (it.speakers || []).map((s) => s.speaker || "");
    // (1) Tisch has her own speaking turn in the transcript.
    if (names.some((n) => TISCH_RE.test(n))) return true;
    // (2) The headline pairs the two, or it's a joint statement.
    if (/joint statement/i.test(title)) return true;
    if (/(mamdani|mayor)\b[^.]*\b(and|joins?|with|&)\b[^.]*\btisch/i.test(title)) return true;
    if (/\btisch\b[^.]*\b(and|joins?|with|&)\b[^.]*(mamdani|mayor)/i.test(title)) return true;
    // (3) The Mayor is present and his remarks place Tisch at the event.
    const mamPresent =
      names.some((n) => MAMDANI_RE.test(n)) ||
      it.mayor_word_count > 0 ||
      it.type === "press_conference" ||
      it.type === "ceremony" ||
      it.type === "statement";
    if (!mamPresent) return false;
    const low = txt.toLowerCase();
    let i = -1;
    while ((i = low.indexOf("tisch", i + 1)) !== -1) {
      const win = txt.slice(Math.max(0, i - 90), i + 90);
      if (/joining me|join me|with us|with me|here today|here with|joined by|alongside|standing|thank(?:s| you)?[^.]{0,40}tisch|tisch[^.]{0,40}(joining|join|thank)/i.test(win)) {
        return true;
      }
    }
    return false;
  }
  function tagCoAppearances() {
    SPOTLIGHT_COUNT = 0;
    CORPUS.items.forEach((it) => {
      it._withTisch = !it._merged && isTischCoAppearance(it);
      if (it._withTisch) SPOTLIGHT_COUNT++;
    });
  }

  function buildTopics() {
    const wrap = $("#topics");
    TOPICS.forEach((topic) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "topic-chip";
      b.dataset.topic = topic;
      b.innerHTML = `<span class="topic-label">${escapeHtml(topic)}</span><span class="topic-count" data-topic-count></span>`;
      b.addEventListener("click", () => toggleTopic(topic));
      wrap.appendChild(b);
    });
  }

  // ---- trends view (themes over time + monthly digest) ----
  function buildTrends() {
    if (!THEMES) return;
    renderTrendLegend();
    renderTrendChart();
    renderSpeech();
    renderDigest();
  }

  // ---- the mayor's language (word cloud + signature phrases) ----
  function renderSpeech() {
    const section = $("#speech");
    if (!section) return;
    const cloud = THEMES.wordcloud || [];
    const phrases = THEMES.signaturePhrases || [];
    // Older topics.json (before this feature) won't have the fields — hide.
    if (!cloud.length && !phrases.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;

    const lang = THEMES.language || {};
    if (lang.mayor_words && lang.mayor_items) {
      const note = $("#speech-note");
      if (note && !note.dataset.counted) {
        const words = Math.round(lang.mayor_words / 1000) + ",000";
        note.insertAdjacentHTML(
          "beforeend",
          ` <span class="speech-basis">Based on about ${words} words across ${lang.mayor_items} items.</span>`
        );
        note.dataset.counted = "1";
      }
    }

    // Word cloud: font size scales with the square root of frequency (so the
    // biggest word doesn't dwarf everything), colour deepens with rank.
    const cwrap = $("#wordcloud");
    if (cwrap) {
      cwrap.innerHTML = "";
      const counts = cloud.map((w) => w.count);
      const min = Math.min(...counts), max = Math.max(...counts);
      const lo = Math.sqrt(min), hi = Math.sqrt(max);
      cloud.forEach((w) => {
        const t = hi > lo ? (Math.sqrt(w.count) - lo) / (hi - lo) : 1; // 0..1
        const size = (0.8 + t * 2.0).toFixed(2); // rem
        const weight = t > 0.66 ? 700 : t > 0.33 ? 600 : 500;
        const color = t > 0.66 ? "var(--accent)" : t > 0.33 ? "var(--fg)" : "var(--fg2)";
        const b = document.createElement("button");
        b.type = "button";
        b.className = "cloud-word";
        b.style.fontSize = size + "rem";
        b.style.fontWeight = weight;
        b.style.color = color;
        b.textContent = w.word;
        b.title = `“${w.word}” — ${w.count.toLocaleString()} times`;
        b.setAttribute("aria-label", `${w.word}, said ${w.count} times`);
        b.addEventListener("click", () => searchMayorPhrase(w.word));
        cwrap.appendChild(b);
      });
    }

    // Signature phrases.
    const pwrap = $("#signature-phrases");
    if (pwrap) {
      pwrap.innerHTML = "";
      phrases.forEach((p) => {
        const li = document.createElement("li");
        li.className = "phrase-item";
        const example = p.example
          ? `<p class="phrase-example">&ldquo;${escapeHtml(p.example)}&rdquo;` +
            (p.exampleUrl
              ? ` <a class="phrase-src" href="${escapeHtml(p.exampleUrl)}" target="_blank" rel="noopener" title="${escapeHtml(p.exampleTitle || "Source")}">↗</a>`
              : "") +
            `</p>`
          : "";
        li.innerHTML =
          `<button type="button" class="phrase-btn">` +
          `<span class="phrase-text">&ldquo;${escapeHtml(p.phrase)}&rdquo;</span>` +
          `<span class="phrase-stat">${p.events} events &middot; ${p.total}&times;</span>` +
          `</button>` +
          example;
        li.querySelector(".phrase-btn").addEventListener("click", () => searchMayorPhrase(p.phrase));
        pwrap.appendChild(li);
      });
    }
  }

  // Jump from a word/phrase to a live, mayor-only keyword search for it.
  function searchMayorPhrase(phrase) {
    TOPIC_FILTER = null;
    renderActiveTopic();
    FEATURED = null;
    renderFeatured();
    if (MODE === "semantic") setMode("keyword");
    const mo = $("#mayor-only");
    if (mo) mo.checked = true;
    // Show every item — the mayor-only filter does the narrowing to his words,
    // so enabling all types and widening scope to every agency surfaces his
    // complete usage (his quotes inside agency press releases are his words too,
    // but agencies are hidden in the default "Mayor & City Hall" scope).
    $$('input[name="type"]').forEach((c) => (c.checked = true));
    setScopeCheckboxes("admin");
    renderScope();
    const inp = $("#q");
    inp.value = /\s/.test(phrase) ? `"${phrase}"` : phrase;
    setView("search");
    runSearch();
    inp.focus();
  }

  // Themes ordered by overall volume; clicking one filters the archive to it.
  function topicsByVolume() {
    return [...THEMES.taxonomy].sort(
      (a, b) => (THEMES.totals[b.id] || 0) - (THEMES.totals[a.id] || 0)
    );
  }

  function renderTrendLegend() {
    const wrap = $("#trend-legend");
    wrap.innerHTML = "";
    topicsByVolume().forEach((t) => {
      const n = THEMES.totals[t.id] || 0;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "legend-chip";
      b.dataset.topic = t.id;
      b.innerHTML =
        `<span class="legend-swatch" style="background:${t.color}"></span>` +
        `<span class="legend-name">${escapeHtml(t.label)}</span>` +
        `<span class="legend-count">${n}</span>`;
      b.addEventListener("click", () => filterByTopic(t.id));
      wrap.appendChild(b);
    });
  }

  function renderTrendChart() {
    const svg = $("#trend-chart");
    const months = THEMES.months;
    const order = topicsByVolume(); // legend order = stack order (biggest at base)
    const totalsPerMonth = months.map((m) =>
      order.reduce((s, t) => s + (THEMES.monthly[m]?.[t.id] || 0), 0)
    );
    const maxTotal = Math.max(...totalsPerMonth, 1);

    const W = 760, H = 300, padL = 8, padR = 8, padT = 18, padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const slot = plotW / months.length;
    const barW = Math.min(74, slot * 0.66);

    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    let html = "";
    months.forEach((m, mi) => {
      const x = padL + mi * slot + (slot - barW) / 2;
      let yCursor = padT + plotH; // start at baseline, stack upward
      order.forEach((t) => {
        const c = THEMES.monthly[m]?.[t.id] || 0;
        if (!c) return;
        const segH = (c / maxTotal) * plotH;
        yCursor -= segH;
        html +=
          `<rect class="trend-seg" data-topic="${t.id}" data-month="${m}" ` +
          `x="${x.toFixed(1)}" y="${yCursor.toFixed(1)}" width="${barW.toFixed(1)}" height="${segH.toFixed(1)}" ` +
          `fill="${t.color}"><title>${formatMonthLong(m)} — ${escapeHtml(t.label)}: ${c} item${c === 1 ? "" : "s"}</title></rect>`;
      });
      // Month label.
      const cx = x + barW / 2;
      html += `<text x="${cx.toFixed(1)}" y="${H - 16}" text-anchor="middle" class="trend-xlabel">${formatMonthShort(m)}</text>`;
      // Partial-month note for the most recent month if it has few days.
      html += `<text x="${cx.toFixed(1)}" y="${(padT - 5).toFixed(1)}" text-anchor="middle" class="trend-total">${totalsPerMonth[mi]}</text>`;
    });
    svg.innerHTML = html;

    // Clicking a segment filters to that theme.
    svg.querySelectorAll(".trend-seg").forEach((seg) => {
      seg.style.cursor = "pointer";
      seg.addEventListener("click", () => filterByTopic(seg.dataset.topic));
    });
    $("#trend-caption").textContent =
      `Items tagged per theme, by month (an item can carry up to three themes). Number above each column is that month's total tags. Click a segment to read those items.`;
  }

  function renderDigest() {
    const wrap = $("#digest");
    wrap.innerHTML = "";
    // Most recent month first.
    const months = [...THEMES.digest].reverse();
    months.forEach((dg) => {
      if (!dg.topTopics.length) return;
      const card = document.createElement("article");
      card.className = "digest-card";
      const themeList = dg.topTopics
        .map((t) => `<button type="button" class="digest-theme" data-topic="${t.id}">${escapeHtml(t.label)} <span>${t.count}</span></button>`)
        .join("");
      let quotesHtml = "";
      dg.topTopics.forEach((tt) => {
        const qs = dg.quotes[tt.id] || [];
        qs.forEach((q) => {
          quotesHtml +=
            `<blockquote class="digest-quote">` +
            `<span class="digest-quote-theme" style="color:${(THEMES.taxonomy.find((x) => x.id === tt.id) || {}).color || ""}">${escapeHtml(tt.label)}</span>` +
            `&ldquo;${escapeHtml(q.text)}&rdquo;` +
            `<cite><a href="${q.url}" target="_blank" rel="noopener">${escapeHtml(q.title)} ↗</a></cite>` +
            `</blockquote>`;
        });
      });
      card.innerHTML =
        `<h4 class="digest-month">${formatMonthLong(dg.month)}</h4>` +
        `<p class="digest-meta">${dg.items} item${dg.items === 1 ? "" : "s"} · leading themes:</p>` +
        `<div class="digest-themes">${themeList}</div>` +
        `<div class="digest-quotes">${quotesHtml}</div>`;
      card.querySelectorAll(".digest-theme").forEach((b) => {
        b.addEventListener("click", () => filterByTopic(b.dataset.topic));
      });
      wrap.appendChild(card);
    });
  }

  function formatMonthLong(ym) {
    const [y, m] = ym.split("-").map(Number);
    const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    return `${months[m - 1]} ${y}`;
  }

  // Topic chip clicks toggle a token (or quoted phrase) in/out of the query.
  // Multi-word topics like "child care" become "child care" (a quoted phrase).
  function toggleTopic(topic) {
    const inp = $("#q");
    const current = inp.value;
    const wantTok = topic.includes(" ") ? `"${topic}"` : topic;
    // See whether wantTok is already in the query.
    const re = new RegExp(
      "(^|\\s)" + escapeRegex(wantTok) + "(\\s|$)",
      "i"
    );
    let next;
    if (re.test(current)) {
      next = current.replace(re, " ").replace(/\s+/g, " ").trim();
    } else {
      next = (current.trim() + " " + wantTok).trim();
    }
    inp.value = next;
    runSearch();
    inp.focus();
  }

  function refreshChipState() {
    const q = $("#q").value;
    $$("#topics .topic-chip").forEach((chip) => {
      const topic = chip.dataset.topic;
      const tok = topic.includes(" ") ? `"${topic}"` : topic;
      const re = new RegExp("(^|\\s)" + escapeRegex(tok) + "(\\s|$)", "i");
      chip.classList.toggle("active", re.test(q));
    });
  }

  function refreshChipCounts(currentRows, currentQuery) {
    // Show count of how many of the current-result items would survive
    // ALSO matching this topic chip — i.e. how much each chip narrows.
    if (!currentQuery) {
      $$(".topic-count[data-topic-count]").forEach((el) => (el.textContent = ""));
      return;
    }
    const allTopics = $$("#topics .topic-chip"); // not the Q&A tab's chips
    allTopics.forEach((chip) => {
      const topic = chip.dataset.topic;
      const tok = topic.includes(" ") ? `"${topic}"` : topic;
      const queryRe = new RegExp("(^|\\s)" + escapeRegex(tok) + "(\\s|$)", "i");
      const cntEl = chip.querySelector("[data-topic-count]");
      if (queryRe.test(currentQuery)) {
        cntEl.textContent = "";
        return;
      }
      // Count rows that ALSO match the topic, by the same rule as a search.
      const sub = new RegExp(termPattern(topic), "iu");
      let n = 0;
      for (const { item } of currentRows) {
        const hay = item.title + "\n" + (item.text || "");
        if (sub.test(hay)) n++;
      }
      cntEl.textContent = n > 0 ? `+${n}` : "";
    });
  }

  // ---- handlers ----
  function attachHandlers() {
    $("#q").addEventListener("input", () => {
      clearTimeout(DEBOUNCE_T);
      DEBOUNCE_T = setTimeout(runSearch, 120);
    });
    $("#clear").addEventListener("click", () => {
      $("#q").value = "";
      runSearch();
      $("#q").focus();
    });
    $$("input[name=type]").forEach((el) =>
      el.addEventListener("change", runSearch)
    );
    $$("input[name=reliability]").forEach((el) =>
      el.addEventListener("change", runSearch)
    );
    $$("input[name=sort]").forEach((el) =>
      el.addEventListener("change", runSearch)
    );
    $("#from").addEventListener("change", runSearch);
    $("#to").addEventListener("change", runSearch);
    $("#mayor-only").addEventListener("change", runSearch);
    $("#spotlight-tisch").addEventListener("click", () => toggleFeatured("tisch"));
    $("#spotlight-nypd").addEventListener("click", () => toggleFeatured("nypd"));
    $("#scope-cityhall").addEventListener("click", () => applyScope("cityhall"));
    $("#scope-nypd").addEventListener("click", () => applyScope("nypd"));
    $("#scope-admin").addEventListener("click", () => applyScope("admin"));
    $("#share").addEventListener("click", copyShareLink);
    $("#more").addEventListener("click", () => SHOW_MORE && SHOW_MORE());
    $("#mode-keyword").addEventListener("click", () => setMode("keyword"));
    $("#mode-semantic").addEventListener("click", () => setMode("semantic"));
    $("#view-search").addEventListener("click", () => setView("search"));
    $("#view-trends").addEventListener("click", () => setView("trends"));
    $("#view-places").addEventListener("click", () => setView("places"));
    $("#view-schedule").addEventListener("click", () => setView("schedule"));
    $("#view-qa").addEventListener("click", () => setView("qa"));
    $("#view-commitments").addEventListener("click", () => setView("commitments"));
    window.addEventListener("popstate", () => {
      // The Press Q&A view (qa.js) keeps its own URL state.
      if (new URLSearchParams(window.location.search).get("view") === "qa") {
        VIEW = "qa";
        applyView();
        return;
      }
      restoreFromURL();
      applyMode();
      runSearch();
    });
  }

  // Keyword search lists newest first by default; a plain-language question
  // lists the closest matches first. Either can be overridden under "Sort by".
  function defaultSort() {
    return MODE === "semantic" ? "relevance" : "date";
  }

  function setSort(value) {
    const radio = document.querySelector(`input[name=sort][value="${value}"]`);
    if (radio) radio.checked = true;
  }

  function setMode(m) {
    if (m === MODE) return;
    MODE = m;
    setSort(defaultSort());
    applyMode();
    if (m === "semantic") ensureSemantic(); // warm up the model
    runSearch();
    $("#q").focus();
  }

  // Reflect MODE in the controls (button state, placeholder, hint).
  function applyMode() {
    const semantic = MODE === "semantic";
    const kb = $("#mode-keyword");
    const sb = $("#mode-semantic");
    kb.classList.toggle("active", !semantic);
    sb.classList.toggle("active", semantic);
    kb.setAttribute("aria-selected", String(!semantic));
    sb.setAttribute("aria-selected", String(semantic));
    $("#mode-hint").classList.toggle("hidden", !semantic);
    $("#q").placeholder = semantic
      ? "Ask in plain language, e.g. how will buses become free?"
      : "Search words, or “an exact phrase”";
  }

  // ---- public schedule view ----
  function fmtHour(h) {
    if (h == null) return "";
    let hr = Math.floor(h), min = Math.round((h - hr) * 60);
    if (min === 60) { hr += 1; min = 0; }
    const ap = hr >= 12 ? "p.m." : "a.m.";
    let h12 = hr % 12; if (h12 === 0) h12 = 12;
    return `${h12}${min ? ":" + String(min).padStart(2, "0") : ""} ${ap}`;
  }

  function renderSchedule() {
    if (!SCHED) return;
    const s = SCHED.stats || {};
    const cov = $("#schedule-coverage");
    if (cov) {
      cov.innerHTML =
        `<strong>${s.days}</strong> schedule days on file (${formatDayLong(s.date_min)} – ${formatDayLong(s.date_max)}), ` +
        `<strong>${s.events}</strong> public events. This tab covers only those days and has not been extended since. For the rest of the year, see &ldquo;Where he&rsquo;s been.&rdquo;`;
    }
    const cards = [
      ["Public events", s.events],
      ["Per day, on average", s.avg_events_per_day],
      ["Open to all press", (s.access_counts || {})["Open to all press"] || 0],
      ["Takes questions", pct(s.takes_questions, s.events)],
      ["Streamed / online", pct(s.streamed, s.events)],
      ["Public day runs", s.earliest_start != null ? `${fmtHour(s.earliest_start)}–${fmtHour(s.latest_end)}` : "—"],
    ];
    const sg = $("#schedule-stats");
    if (sg) {
      sg.innerHTML = cards.map(([label, val]) =>
        `<div class="stat-card"><div class="stat-num">${val}</div><div class="stat-label">${label}</div></div>`
      ).join("");
    }
    // Type bars.
    const types = Object.entries(s.type_counts || {}).sort((a, b) => b[1] - a[1]);
    const maxT = Math.max(1, ...types.map((t) => t[1]));
    const tb = $("#schedule-types");
    if (tb) {
      tb.innerHTML = types.map(([label, n]) =>
        `<div class="type-row">` +
        `<span class="type-name">${escapeHtml(label)}</span>` +
        `<span class="type-bar"><span class="type-fill" style="width:${(n / maxT * 100).toFixed(1)}%"></span></span>` +
        `<span class="type-count">${n}</span>` +
        `</div>`
      ).join("");
    }
    // Press-access breakdown.
    const access = Object.entries(s.access_counts || {});
    const maxA = Math.max(1, ...access.map((a) => a[1]));
    const ab = $("#schedule-access");
    if (ab) {
      ab.innerHTML = access.map(([label, n]) =>
        `<div class="type-row">` +
        `<span class="type-name">${escapeHtml(label)}</span>` +
        `<span class="type-bar"><span class="type-fill" style="width:${(n / maxA * 100).toFixed(1)}%"></span></span>` +
        `<span class="type-count">${n}</span>` +
        `</div>`
      ).join("");
    }
    // Day-by-day, most recent first.
    const dd = $("#schedule-days");
    if (dd) {
      dd.innerHTML = [...SCHED.days].reverse().map((d) => {
        const events = d.events.map((e) => {
          const flags = [];
          if (e.access) {
            const open = e.access === "Open to all press";
            const dim = e.access === "Closed to press" || e.access === "Broadcast / remote";
            flags.push(`<span class="ev-flag ${open ? "ev-open" : dim ? "ev-closed" : ""}">${escapeHtml(e.access)}</span>`);
          }
          if (e.takes_questions) flags.push(`<span class="ev-flag">takes questions</span>`);
          if (e.streamed) flags.push(`<span class="ev-flag">streamed</span>`);
          return `<li class="ev">` +
            `<span class="ev-time">${escapeHtml(e.time)}${e.approx ? " <span class='ev-approx'>approx.</span>" : ""}</span>` +
            `<span class="ev-body"><span class="ev-title">${escapeHtml(e.title)}</span>` +
            `<span class="ev-meta"><span class="ev-type">${escapeHtml(e.type)}</span>` +
            (e.location ? ` &middot; <span class="ev-loc">${escapeHtml(e.location)}</span>` : "") +
            flags.join("") + `</span></span></li>`;
        }).join("");
        const body = d.events.length
          ? `<ol class="ev-list">${events}</ol>`
          : `<p class="ev-none">No public events scheduled.</p>`;
        return `<article class="sched-day">` +
          `<h4 class="sched-date">${formatDayLong(d.date)}` +
          `<span class="sched-weekday">${escapeHtml(d.weekday || "")}</span></h4>` +
          body + `</article>`;
      }).join("");
    }
  }

  function pct(n, d) { return d ? Math.round((n / d) * 100) + "%" : "—"; }

  function formatDayLong(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    return `${months[m - 1]} ${d}, ${y}`;
  }

  // ---- views (search vs. trends) ----
  function setView(v) {
    if (v === VIEW) return;
    VIEW = v;
    applyView();
    if (v === "search") loadText().catch(() => {});
  }

  function applyView() {
    const tabs = {
      search: { tab: "#view-search", panel: "#search-view", show: true },
      trends: { tab: "#view-trends", panel: "#trends-view", show: !!THEMES },
      places: { tab: "#view-places", panel: "#places-view", show: true },
      schedule: { tab: "#view-schedule", panel: "#schedule-view", show: !!SCHED },
      qa: { tab: "#view-qa", panel: "#qa-view", show: true },
      commitments: { tab: "#view-commitments", panel: "#commitments-view", show: true },
    };
    Object.entries(tabs).forEach(([name, o]) => {
      const tab = $(o.tab);
      const active = VIEW === name;
      $(o.panel).classList.toggle("hidden", !active);
      if (!tab) return;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.classList.toggle("hidden", !o.show); // hide tab if its data didn't load
    });
    if (VIEW !== "search" && !URL_RESTORING) toTabs();
    // Leaving the Q&A or map view hands the URL back to the archive search.
    const urlView = new URLSearchParams(window.location.search).get("view");
    if (["qa", "places"].includes(urlView) && VIEW !== urlView) {
      history.replaceState(null, "", window.location.pathname);
      runSearch();
    }
    document.dispatchEvent(new CustomEvent("vc:viewchange", { detail: VIEW }));
  }

  // Start a newly opened tab at its beginning without pushing the page back to the masthead.
  function toTabs() {
    const y = $("main").getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > y) window.scrollTo({ top: y, behavior: "auto" });
  }

  // Restrict the result set to a tagged theme, jump to search, and show a pill.
  function filterByTopic(id) {
    TOPIC_FILTER = id || null;
    renderActiveTopic();
    setView("search");
    runSearch();
  }

  // Toggle a featured filter ("tisch" or "nypd"). Mutually exclusive — clicking
  // an active chip clears it; clicking the other switches to it.
  function toggleFeatured(kind) {
    FEATURED = FEATURED === kind ? null : kind;
    // NYPD crime briefings aren't in the semantic index, so isolate them in
    // keyword mode to avoid an empty plain-language result set.
    if (FEATURED === "nypd" && MODE === "semantic") setMode("keyword");
    renderFeatured();
    setView("search");
    runSearch();
  }

  function renderFeatured() {
    const chips = [
      { id: "#spotlight-tisch", kind: "tisch", count: SPOTLIGHT_COUNT },
      { id: "#spotlight-nypd", kind: "nypd", count: BRIEFINGS_COUNT },
    ];
    chips.forEach(({ id, kind, count }) => {
      const btn = $(id);
      if (!btn) return;
      const on = FEATURED === kind;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.classList.toggle("active", on);
      const c = btn.querySelector(".spotlight-count");
      if (c) c.textContent = count ? `(${count})` : "";
    });
    // Show the note for whichever filter is active.
    const note = $("#spotlight-note");
    if (note) note.dataset.active = FEATURED || "";
  }

  function topicLabel(id) {
    const t = (THEMES && THEMES.taxonomy) ? THEMES.taxonomy.find((x) => x.id === id) : null;
    return t ? t.label : id;
  }

  function renderActiveTopic() {
    const el = $("#active-topic");
    if (!TOPIC_FILTER) {
      el.classList.add("hidden");
      el.innerHTML = "";
      return;
    }
    el.classList.remove("hidden");
    el.innerHTML =
      `<span class="active-topic-label">Theme: <strong>${escapeHtml(topicLabel(TOPIC_FILTER))}</strong></span>` +
      `<button type="button" class="active-topic-clear" aria-label="Clear theme filter">Clear &times;</button>`;
    el.querySelector(".active-topic-clear").addEventListener("click", () => {
      TOPIC_FILTER = null;
      renderActiveTopic();
      runSearch();
    });
  }

  function topicPasses(item) {
    if (!TOPIC_FILTER) return true;
    return Array.isArray(item._topics) && item._topics.includes(TOPIC_FILTER);
  }

  // Lazy-load transformers.js (from CDN) and the precomputed passage vectors.
  // Nothing here runs unless the user switches to plain-language mode, so
  // keyword users never download the model.
  function ensureSemantic() {
    if (SEM_READY) return Promise.resolve();
    if (SEM_LOADING) return SEM_LOADING;
    SEM_LOADING = (async () => {
      const [{ pipeline }, embData] = await Promise.all([
        import(SEM_CDN),
        fetch("data/embeddings.json?v=" + new Date().toISOString().slice(0, 10)).then((r) => {
          if (!r.ok) throw new Error("embeddings " + r.status);
          return r.json();
        }),
      ]);
      const bytes = Uint8Array.from(atob(embData.vectors), (c) => c.charCodeAt(0));
      const raw = new Int8Array(bytes.buffer);
      const dims = embData.dims;
      const count = embData.count;
      const mean = Float32Array.from(embData.mean);
      // Pre-center every passage vector against the corpus mean and renormalise
      // to unit length, so a query dot-product is a true cosine on the centered
      // vectors. This is what gives plain-language search its discrimination.
      const cvecs = new Float32Array(count * dims);
      for (let c = 0; c < count; c++) {
        const base = c * dims;
        let norm = 0;
        for (let d = 0; d < dims; d++) {
          const v = raw[base + d] / 127 - mean[d];
          cvecs[base + d] = v;
          norm += v * v;
        }
        norm = Math.sqrt(norm) || 1;
        for (let d = 0; d < dims; d++) cvecs[base + d] /= norm;
      }
      EMB = { dims, count, chunks: embData.chunks, mean, cvecs };
      EXTRACTOR = await pipeline("feature-extraction", embData.model);
      SEM_READY = true;
    })();
    return SEM_LOADING;
  }

  // Embed the query, score every passage by cosine similarity, and keep the
  // best-scoring passage per document.
  async function semanticRank(q) {
    await ensureSemantic();
    const out = await EXTRACTOR(q, { pooling: "mean", normalize: true });
    const { dims, count, chunks, cvecs, mean } = EMB;
    // Center the query against the same corpus mean, then renormalise.
    const qv = new Float32Array(dims);
    let qn = 0;
    for (let d = 0; d < dims; d++) {
      const v = out.data[d] - mean[d];
      qv[d] = v;
      qn += v * v;
    }
    qn = Math.sqrt(qn) || 1;
    for (let d = 0; d < dims; d++) qv[d] /= qn;

    const best = new Map(); // itemIndex -> {cos, s, e}
    for (let c = 0; c < count; c++) {
      const base = c * dims;
      let cos = 0;
      for (let d = 0; d < dims; d++) cos += qv[d] * cvecs[base + d];
      const ch = chunks[c];
      const cur = best.get(ch.i);
      if (!cur || cos > cur.cos) best.set(ch.i, { cos, s: ch.s, e: ch.e });
    }
    return best;
  }

  async function runSemanticSearch() {
    const myseq = ++SEM_SEQ;
    const q = $("#q").value.trim();
    const enabledTypes = new Set($$("input[name=type]:checked").map((el) => el.value));
    const fromIso = $("#from").value || "";
    const toIso = $("#to").value || "";
    const sortMode = $$("input[name=sort]:checked")[0]?.value || "relevance";
    const mayorOnly = $("#mayor-only").checked;
    RELIABILITY_ON = currentReliability();
    SOURCE_ON = currentSources();
    refreshChipState();

    $("#empty").classList.add("hidden");
    $("#summary").textContent = SEM_READY
      ? "Searching by meaning…"
      : "Loading the language model (first time only, ~35 MB)…";

    let best;
    try {
      best = await semanticRank(q);
    } catch (err) {
      $("#summary").textContent = "Could not load plain-language search: " + err.message;
      return;
    }
    if (myseq !== SEM_SEQ) return; // a newer query superseded this one

    let rows = [];
    for (const [i, info] of best) {
      const item = CORPUS.items[i];
      if (!itemPasses(item, enabledTypes, mayorOnly)) continue;
      if (!withinDate(item.iso_date, fromIso, toIso)) continue;
      if (!topicPasses(item)) continue;
      if (FEATURED === "tisch" && !item._withTisch) continue;
      if (FEATURED === "nypd" && item.type !== "crime_briefing") continue;
      rows.push({ item, score: info.cos, terms: [], passage: { s: info.s, e: info.e } });
    }
    // Rank by relevance, then keep the cluster near the top: above an absolute
    // floor and within a margin of the best hit. This adapts to each query so a
    // sharp query returns a tight set and a vague one returns more.
    rows.sort((a, b) => b.score - a.score);
    const top = rows.length ? rows[0].score : 0;
    const floor = Math.max(SEM_MIN_COS, top - SEM_MARGIN);
    rows = rows.filter((r) => r.score >= floor).slice(0, SEM_MAX_ROWS);
    if (sortMode === "date") {
      rows.sort((a, b) => (b.item.iso_date || "").localeCompare(a.item.iso_date || ""));
    }

    LAST_RESULTS = rows;
    writeURL({ q, fromIso, toIso, sortMode, mayorOnly, enabledTypes });
    render(rows, q, mayorOnly, { all: [] }, true);
    renderFrequency(rows, q);
    refreshChipCounts(rows, q);
  }

  async function copyShareLink() {
    const btn = $("#share");
    const url = window.location.href;
    let ok = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {}
    }
    if (!ok) {
      // Fallback: select a temporary input and execCommand copy.
      const tmp = document.createElement("input");
      tmp.value = url;
      document.body.appendChild(tmp);
      tmp.select();
      try { document.execCommand("copy"); ok = true; } catch {}
      document.body.removeChild(tmp);
    }
    btn.textContent = ok ? "Link copied!" : "Press Cmd+C to copy";
    btn.classList.add("copied");
    setTimeout(() => {
      btn.textContent = "Copy share link";
      btn.classList.remove("copied");
    }, 2000);
  }

  // ---- URL params ----
  function restoreFromURL() {
    URL_RESTORING = true;
    const p = new URLSearchParams(window.location.search);
    if (p.get("view") === "qa") VIEW = "qa";
    if (p.get("view") === "commitments") VIEW = "commitments";
    if (p.get("view") === "places") VIEW = "places";
    MODE = p.get("mode") === "semantic" ? "semantic" : "keyword";
    if (p.has("q")) $("#q").value = p.get("q");
    if (p.has("from")) $("#from").value = p.get("from");
    if (p.has("to")) $("#to").value = p.get("to");
    setSort(["date", "relevance"].includes(p.get("sort")) ? p.get("sort") : defaultSort());
    if (p.has("mayor_only")) {
      $("#mayor-only").checked = p.get("mayor_only") === "1";
    }
    if (p.has("types")) {
      const types = new Set(p.get("types").split(","));
      $$("input[name=type]").forEach((el) => {
        el.checked = types.has(el.value);
      });
    }
    // Scope/source: ?scope= preset, ?sources= custom, else default to City Hall
    // so the Mayor stays front and center.
    if (p.has("scope")) {
      setScopeCheckboxes(p.get("scope") === "admin" ? "admin" : p.get("scope") === "nypd" ? "nypd" : "cityhall");
    } else if (p.has("sources")) {
      const srcs = new Set(p.get("sources").split(","));
      $$("input[name=source]").forEach((el) => { el.checked = srcs.has(el.value); });
    } else {
      setScopeCheckboxes("cityhall");
    }
    renderScope();
    FEATURED = p.get("with") === "tisch" ? "tisch"
      : (p.get("show") === "nypd-briefings" ? "nypd" : null);
    renderFeatured();
    URL_RESTORING = false;
  }

  function writeURL(state) {
    if (URL_RESTORING || VIEW === "qa" || VIEW === "commitments" || VIEW === "places") return;
    const p = new URLSearchParams();
    if (MODE === "semantic") p.set("mode", "semantic");
    if (state.q) p.set("q", state.q);
    if (state.fromIso) p.set("from", state.fromIso);
    if (state.toIso) p.set("to", state.toIso);
    if (state.sortMode && state.sortMode !== defaultSort()) p.set("sort", state.sortMode);
    if (state.mayorOnly) p.set("mayor_only", "1");
    if (FEATURED === "tisch") p.set("with", "tisch");
    if (FEATURED === "nypd") p.set("show", "nypd-briefings");
    // Only write `types` if it's not the default set.
    const enabled = [...state.enabledTypes].sort();
    const defaults = ["agency_release", "ceremony", "crime_briefing", "media_appearance", "op_ed", "press_conference", "speech", "statement", "video"];
    if (JSON.stringify(enabled) !== JSON.stringify(defaults)) {
      p.set("types", enabled.join(","));
    }
    // Scope/source: a recognised scope preset is written as ?scope= (City Hall
    // is the default, so it gets no param); a custom source selection as ?sources=.
    const scope = currentScope();
    if (scope === "nypd" || scope === "admin") {
      p.set("scope", scope);
    } else if (scope === null) {
      const onSrc = $$("input[name=source]").filter((b) => b.checked).map((b) => b.value);
      if (onSrc.length) p.set("sources", onSrc.sort().join(","));
    }
    const qs = p.toString();
    const newUrl = qs ? "?" + qs : window.location.pathname;
    history.replaceState(null, "", newUrl);
  }

  // ---- search ----
  // Parse a query into bare tokens and quoted phrases. `"rent freeze" Albany`
  // becomes {phrases: ["rent freeze"], tokens: ["Albany"], all: ["rent freeze", "Albany"]}.
  function parseQuery(q) {
    const phrases = [];
    let stripped = q;
    // Pull out double-quoted phrases first.
    stripped = stripped.replace(/[“"]([^”"]+)[”"]/g, (_, p) => {
      const phrase = p.trim();
      if (phrase) phrases.push(phrase);
      return " ";
    });
    // "child care" and "childcare" are the same subject, spelled both ways in
    // the source text, so treat them as one term (see termPattern).
    stripped = stripped.replace(/(^|\s)child[\s-]+care(?=\s|$)/giu, "$1childcare");
    const tokens = stripped
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const all = [...phrases, ...tokens];
    // For MiniSearch we still want a token-style query (it doesn't natively
    // support phrase queries). The phrase will be re-checked as a substring
    // after the tokenized search runs.
    const words = [...phrases.flatMap((p) => p.split(/\s+/)), ...tokens]
      .filter((s) => s.length >= 2);
    const minisearchQuery = words.length
      ? {
          combineWith: "AND",
          queries: words.map((w) =>
            /^childcare$/i.test(w)
              ? { combineWith: "OR", queries: [w, { combineWith: "AND", queries: ["child", "care"] }] }
              : w
          ),
        }
      : null;
    return { phrases, tokens, all, minisearchQuery };
  }

  // Regex source for one search term (a bare word or a quoted phrase). It
  // matches from the start of a word, so "rent" finds "rents" and "rental" but
  // not "parent" or "different" — the same rule as the Press Q&A tab. Only Latin
  // letters and digits count as a word in progress, so Chinese terms, which are
  // written without spaces, still match mid-sentence. Search, highlighting and
  // the topic-chip counts all use this one definition.
  function termPattern(term) {
    const body = /^child[\s-]*care$/i.test(term)
      ? "child[\\s-]*care"
      : term
          .split(/\s+/)
          .map((w) => escapeRegex(w).replace(/['’]/g, "['’]"))
          .join("\\s+");
    return "(?<![\\p{Script=Latin}\\p{N}])" + body;
  }

  function runSearch() {
    const q = $("#q").value.trim();
    // Browsing works from the small list. Anything that reads what was said has
    // to wait for the full text; loadText() reruns the search when it arrives.
    if (!TEXT_READY && (q || $("#mayor-only").checked || FEATURED === "tisch")) {
      TEXT_WANTED = true;
      showWaiting("Loading the full text to search…");
      loadText().catch(() => {});
      return;
    }
    TEXT_WANTED = false;
    // Plain-language mode handles a non-empty query asynchronously. With an
    // empty query there's nothing to rank, so fall through to the shared
    // date-sorted listing below.
    if (MODE === "semantic" && q) {
      runSemanticSearch();
      return;
    }
    const enabledTypes = new Set(
      $$("input[name=type]:checked").map((el) => el.value)
    );
    const fromIso = $("#from").value || "";
    const toIso = $("#to").value || "";
    const sortMode = $$("input[name=sort]:checked")[0]?.value || "date";
    const mayorOnly = $("#mayor-only").checked;
    const parsed = parseQuery(q);
    RELIABILITY_ON = currentReliability();
    SOURCE_ON = currentSources();
    refreshChipState();

    // When "Only the Mayor's words" is on, pull press releases that have
    // Mayor quotes into the result set even if the chip isn't checked —
    // those quotes are exactly what the user is asking to see.
    const effectiveTypes = new Set(enabledTypes);
    if (mayorOnly) effectiveTypes.add("other_with_quotes");

    let rows;
    if (q.length === 0) {
      rows = CORPUS.items
        .filter((it) => itemPasses(it, enabledTypes, mayorOnly))
        .filter((it) => withinDate(it.iso_date, fromIso, toIso))
        .map((it) => ({ item: it, score: 0, terms: [] }));
    } else {
      // Every word and quoted phrase must appear (AND), matched from the start
      // of a word — see termPattern. "Only the mayor's words" looks only in his.
      const requirements = parsed.all
        .filter((s) => s.length >= 2)
        .map((s) => new RegExp(termPattern(s), "iu"));
      rows = !requirements.length ? [] : CORPUS.items
        .filter((it) => itemPasses(it, enabledTypes, mayorOnly))
        .filter((it) => withinDate(it.iso_date, fromIso, toIso))
        .filter((it) => {
          const hay = mayorOnly
            ? (it.mayor_text || "")
            : (it.title + "\n" + (it.text || ""));
          return requirements.every((re) => re.test(hay));
        })
        .map((it) => ({ item: it, score: 0, terms: [] }));
    }

    if (TOPIC_FILTER) rows = rows.filter(({ item }) => topicPasses(item));
    if (FEATURED === "tisch") rows = rows.filter(({ item }) => item._withTisch);
    if (FEATURED === "nypd") rows = rows.filter(({ item }) => item.type === "crime_briefing");

    // Newest first; "Relevance" then reorders by match strength.
    rows.sort((a, b) =>
      (b.item.iso_date || "").localeCompare(a.item.iso_date || "")
    );
    if (sortMode === "relevance" && rows.length && q && !MS_FAILED) {
      if (!MS) {
        showWaiting("Ranking by relevance…");
        ensureIndex();
        return;
      }
      const scores = new Map(MS.search(parsed.minisearchQuery).map((h) => [CORPUS.items[h.id], h.score]));
      rows.forEach((r) => { r.score = scores.get(r.item) || 0; });
      rows.sort((a, b) => b.score - a.score);
    }
    LAST_RESULTS = rows;
    writeURL({ q, fromIso, toIso, sortMode, mayorOnly, enabledTypes });
    render(rows, q, mayorOnly, parsed);
    renderFrequency(rows, q);
    refreshChipCounts(rows, q);
  }

  // Read the reliability checkboxes; null means "no filter" (all pass).
  function currentReliability() {
    const boxes = $$("input[name=reliability]");
    if (!boxes.length) return null;
    const on = new Set(boxes.filter((b) => b.checked).map((b) => b.value));
    return on.size === boxes.length ? null : on;
  }

  // Read the source/agency checkboxes; null means "no filter" (all pass).
  function currentSources() {
    const boxes = $$("input[name=source]");
    if (!boxes.length) return null;
    const on = new Set(boxes.filter((b) => b.checked).map((b) => b.value));
    return on.size === boxes.length ? null : on;
  }

  // Build the source/agency filter from the corpus's source counts. Dynamic so
  // newly-added agencies appear automatically. Mayor's Office first, then other
  // transcript sources, then city agencies; by volume within each group.
  function buildSourceFilter() {
    const wrap = $("#sources");
    if (!wrap) return;
    const counts = (CORPUS && CORPUS.source_counts) || {};
    const rank = (s) => (s === "nyc.gov" ? 0 : AGENCY_SOURCES.includes(s) ? 2 : 1);
    const order = Object.keys(counts).sort(
      (a, b) => rank(a) - rank(b) || (counts[b] - counts[a])
    );
    wrap.innerHTML = "";
    order.forEach((src) => {
      const label = document.createElement("label");
      label.innerHTML =
        `<input type="checkbox" name="source" value="${escapeHtml(src)}" checked /> ` +
        `${escapeHtml(sourceLabel(src))} <span class="count">(${counts[src]})</span>`;
      wrap.appendChild(label);
    });
    $$("input[name=source]").forEach((el) =>
      el.addEventListener("change", () => { renderScope(); runSearch(); })
    );
  }

  // ---- search scope (City Hall / + NYPD / whole administration) -------------
  // A fast preset over the granular source checkboxes: keeps the Mayor front and
  // center by default, with the rest of the administration one click away.
  function setScopeCheckboxes(scope) {
    const on = new Set(scopeSources(scope));
    $$("input[name=source]").forEach((b) => { b.checked = on.has(b.value); });
  }
  function currentScope() {
    const checked = new Set(
      $$("input[name=source]").filter((b) => b.checked).map((b) => b.value)
    );
    for (const s of ["cityhall", "nypd", "admin"]) {
      const want = new Set(scopeSources(s));
      if (checked.size === want.size && [...checked].every((v) => want.has(v))) return s;
    }
    return null; // a custom source selection — no preset is highlighted
  }
  function applyScope(scope) {
    setScopeCheckboxes(scope);
    renderScope();
    runSearch();
  }
  function renderScope() {
    const active = currentScope();
    [["cityhall", "#scope-cityhall"], ["nypd", "#scope-nypd"], ["admin", "#scope-admin"]]
      .forEach(([s, id]) => {
        const b = $(id);
        if (!b) return;
        b.classList.toggle("active", s === active);
        b.setAttribute("aria-pressed", s === active ? "true" : "false");
      });
  }
  function renderScopeCounts() {
    const counts = (CORPUS && CORPUS.source_counts) || {};
    const sum = (srcs) => srcs.reduce((n, s) => n + (counts[s] || 0), 0);
    const map = {
      cityhall: sum(scopeSources("cityhall")),
      nypd: sum(scopeSources("nypd")),
      admin: sum(scopeSources("admin")),
    };
    Object.entries(map).forEach(([k, n]) => {
      const el = document.querySelector(`[data-scope-count="${k}"]`);
      if (el) el.textContent = n ? `(${n})` : "";
    });
  }

  function itemPasses(it, enabledTypes, mayorOnly) {
    if (it._merged) return false; // shown under its official transcript
    // "Only the Mayor's words" is a deliberate lens — it always applies, even to
    // a featured set.
    if (mayorOnly) {
      // Strict: only include items where there's text we know the Mayor
      // himself said (transcript turns where he was the speaker, the entire
      // body of his speeches/statements/ceremonies, or his attributed
      // quotes inside press releases).
      if (!it.mayor_text) return false;
      // Press releases sneak in regardless of the type chip when they
      // contain a Mamdani quote.
      if (it.type === "other") return !!it.has_mayor_quotes;
    }
    // Featured chips ("Tisch together", "NYPD crime briefings") are an explicit
    // selection — authoritative over the scope/source, reliability and type
    // filters, so the highlighted set shows even from a narrower scope.
    if (FEATURED === "tisch" && it._withTisch) return true;
    if (FEATURED === "nypd" && it.type === "crime_briefing") return true;
    if (SOURCE_ON && !SOURCE_ON.has(it.source || "nyc.gov")) return false;
    if (RELIABILITY_ON && !RELIABILITY_ON.has(it.reliability || "official")) {
      return false;
    }
    return enabledTypes.has(it.type);
  }

  function tokenizeQuery(q) {
    return q
      .toLowerCase()
      .split(/\s+/)
      .map((s) => s.replace(/[^\p{L}\p{N}-]/gu, ""))
      .filter((s) => s.length >= 3);
  }

  function withinDate(iso, from, to) {
    if (!iso) return true;
    if (from && iso < from) return false;
    if (to && iso > to) return false;
    return true;
  }

  // ---- frequency sparkline ----
  function renderFrequency(rows, q) {
    const wrap = $("#frequency");
    if (!q || rows.length === 0) {
      wrap.classList.add("hidden");
      return;
    }
    // Bucket rows by month.
    const buckets = new Map();
    rows.forEach(({ item }) => {
      if (!item.iso_date) return;
      const ym = item.iso_date.slice(0, 7);
      buckets.set(ym, (buckets.get(ym) || 0) + 1);
    });
    // Build full month range from corpus min/max so empty months show.
    const allDates = CORPUS.items.map((i) => i.iso_date).filter(Boolean).sort();
    if (allDates.length === 0) return;
    const start = allDates[0].slice(0, 7);
    const end = allDates[allDates.length - 1].slice(0, 7);
    const months = monthRange(start, end);
    const counts = months.map((m) => buckets.get(m) || 0);
    const max = Math.max(...counts, 1);

    const w = 480;
    const h = 36;
    const slotW = w / months.length;
    const barW = Math.max(4, slotW * 0.55);
    const svg = $("#frequency-chart");
    svg.setAttribute("viewBox", `0 0 ${w} ${h + 14}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    let html = "";
    counts.forEach((c, i) => {
      const bh = c === 0 ? 1 : Math.max(2, (c / max) * h);
      const x = i * slotW + (slotW - barW) / 2;
      const y = h - bh;
      const fill = c === 0 ? "var(--line)" : "var(--accent)";
      html += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${bh.toFixed(2)}" fill="${fill}"><title>${months[i]}: ${c}</title></rect>`;
    });
    // Month labels — first, last, and any peak.
    const labelIdxs = new Set([0, months.length - 1]);
    const peakIdx = counts.indexOf(max);
    if (peakIdx > 0 && peakIdx < months.length - 1) labelIdxs.add(peakIdx);
    labelIdxs.forEach((i) => {
      const x = i * slotW + slotW / 2;
      const m = months[i];
      const lbl = formatMonthShort(m);
      html += `<text x="${(i === 0 ? slotW * 0.22 : x).toFixed(2)}" y="${h + 11}" text-anchor="${i === 0 ? "start" : "middle"}" font-size="11" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" fill="var(--fg2)">${lbl}${i === peakIdx && max > 1 ? `: ${max}` : ""}</text>`;
    });
    svg.innerHTML = html;
    $("#frequency-term").textContent = `“${q}”`;
    wrap.classList.remove("hidden");
  }

  function monthRange(startYM, endYM) {
    const out = [];
    const [sy, sm] = startYM.split("-").map(Number);
    const [ey, em] = endYM.split("-").map(Number);
    let y = sy, m = sm;
    while (y < ey || (y === ey && m <= em)) {
      out.push(`${y}-${String(m).padStart(2, "0")}`);
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return out;
  }

  function formatMonthShort(ym) {
    const [y, m] = ym.split("-").map(Number);
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${months[m - 1]} ${String(y).slice(2)}`;
  }

  // ---- render ----
  // Clear the results while a search waits on a download.
  function showWaiting(message) {
    SHOW_MORE = null;
    $("#results").innerHTML = "";
    $("#more").classList.add("hidden");
    $("#empty").classList.add("hidden");
    $("#frequency").classList.add("hidden");
    $("#summary").textContent = message;
  }

  function render(rows, q, mayorOnly, parsed, semantic) {
    const list = $("#results");
    list.innerHTML = "";
    const empty = $("#empty");
    const summary = $("#summary");
    SHOW_MORE = null;
    $("#more").classList.add("hidden");

    if (rows.length === 0) {
      empty.classList.remove("hidden");
      summary.textContent = q
        ? semantic
          ? `Nothing closely related to “${q}”${mayorOnly ? " in the mayor's words" : ""}. Try rephrasing.`
          : `No matches for “${q}”${mayorOnly ? " in the mayor's words" : ""}.`
        : "No items match your filters.";
      return;
    }
    empty.classList.add("hidden");
    const scopeNote = mayorOnly ? " in the mayor's words" : "";
    if (semantic) {
      summary.textContent =
        `${rows.length} item${rows.length === 1 ? "" : "s"} most related to “${q}”${scopeNote}, ${
          $$("input[name=sort]:checked")[0]?.value === "date" ? "newest first" : "ranked by relevance"
        }.`;
    } else {
      summary.textContent = q
        ? `${rows.length} item${rows.length === 1 ? "" : "s"} matching “${q}”${scopeNote}.`
        : `Showing ${rows.length} item${rows.length === 1 ? "" : "s"}${mayorOnly ? " (mayor's words only)" : ""}.`;
    }

    // Build highlight regex from parsed query: phrases highlight as
    // whole units (longest-first so "vital city" wins over "vital" / "city").
    let re = null;
    if (parsed && parsed.all && parsed.all.length) {
      const sorted = [...parsed.all].sort((a, b) => b.length - a.length);
      const alts = sorted.map(termPattern);
      re = new RegExp("(" + alts.join("|") + ")", "giu");
    } else if (q) {
      const terms = extractTerms(q, rows);
      if (terms.length) re = buildHighlightRe(terms);
    }

    let shown = 0;
    SHOW_MORE = () => {
      const frag = document.createDocumentFragment();
      const end = Math.min(shown + PAGE_SIZE, rows.length);
      for (; shown < end; shown++) {
        frag.appendChild(buildRow(rows[shown], shown, re, mayorOnly));
      }
      list.appendChild(frag);
      const left = rows.length - shown;
      const more = $("#more");
      more.classList.toggle("hidden", left === 0);
      more.textContent = `Show ${Math.min(PAGE_SIZE, left)} more (${left.toLocaleString()} left)`;
    };
    SHOW_MORE();
  }

  // Pull the matched passage out of an item's body for the semantic snippet.
  function passageText(item, passage) {
    const body = item.text || "";
    let s = passage.s, e = passage.e;
    const seg = body.slice(s, e).replace(/\s+/g, " ").trim();
    const before = s > 0 ? "<span class='ellipsis'>…</span>" : "";
    const after = e < body.length ? "<span class='ellipsis'>…</span>" : "";
    return before + escapeHtml(seg) + after;
  }

  function extractTerms(q, rows) {
    const set = new Set();
    rows.forEach((r) => (r.terms || []).forEach((t) => set.add(t.toLowerCase())));
    if (set.size === 0) {
      tokenizeQuery(q).forEach((t) => set.add(t));
    }
    return Array.from(set);
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buildHighlightRe(terms) {
    const sorted = [...terms].sort((a, b) => b.length - a.length);
    return new RegExp("(" + sorted.map(escapeRegex).join("|") + ")", "giu");
  }

  function buildRow(row, idx, re, mayorOnly) {
    const { item, passage } = row;
    const li = document.createElement("li");
    li.dataset.idx = idx;

    const rowEl = document.createElement("div");
    rowEl.className = "result-row";

    const meta = document.createElement("div");
    meta.className = "result-meta";
    const badge = document.createElement("span");
    badge.className = "badge " + item.type;
    badge.textContent = TYPE_LABEL[item.type] || item.type;
    const date = document.createElement("span");
    date.textContent = item.date || item.iso_date;
    // Dated by the event, not the posting; date_corrections.json has the evidence.
    if (item.posted_iso_date) {
      const posted = new Date(item.posted_iso_date + "T12:00:00")
        .toLocaleDateString("en-US", { month: "long", day: "numeric" });
      date.textContent += ` (posted ${posted})`;
      date.title = item.date_note || "";
    }
    const wc = document.createElement("span");
    wc.textContent = `${item.word_count.toLocaleString()} words`;
    meta.append(badge, date, wc);
    // Provenance: flag the source + transcript reliability for anything that
    // isn't a default official nyc.gov transcript.
    const src = item.source || "nyc.gov";
    if (src !== "nyc.gov") {
      const prov = document.createElement("span");
      prov.className = "provenance " + (item.reliability || "verified");
      const rl = RELIABILITY_LABEL[item.reliability] || "";
      prov.textContent = sourceLabel(src) + (rl ? " · " + rl : "");
      meta.append(prov);
    }
    const quoteCount = item.mayor_quotes ? item.mayor_quotes.length : (item.quote_count || 0);
    if ((item.type === "other" || item.type === "crime_briefing") && quoteCount) {
      // Only flag "Mamdani quoted" when the search match is actually inside
      // one of the Mamdani quotes — otherwise the press release matched on
      // some third-party quote and the flag would be misleading.
      const matchInQuote = !re || item.mayor_quotes.some((q) => {
        const r = new RegExp(re.source, re.flags);
        return r.test(q);
      });
      if (matchInQuote) {
        const qm = document.createElement("span");
        qm.className = "quote-flag";
        qm.textContent = re
          ? "Mamdani quoted on this"
          : `${quoteCount} Mamdani quote${quoteCount === 1 ? "" : "s"}`;
        meta.append(qm);
      }
    }
    // Legacy video items (captured before the source/reliability schema) still
    // carry their caption-source note; newer ones use the provenance chip above.
    if (item.type === "video" && item.caption_source && !item.source) {
      const cs = document.createElement("span");
      cs.className = "caption-source";
      cs.textContent = item.caption_source === "manual"
        ? "manual captions"
        : "auto-captions (may contain errors)";
      meta.append(cs);
    }

    const title = document.createElement("h2");
    title.className = "result-title";
    title.innerHTML = highlight(item.title, re);

    const snip = document.createElement("p");
    snip.className = "result-snippet";
    // Semantic results carry the best-matching passage; show it directly
    // (there's no keyword regex to highlight in plain-language mode).
    if (passage) {
      snip.innerHTML = passageText(item, passage);
    } else {
    let snipText;
    if (mayorOnly) {
      snipText = item.mayor_text || item.text || "";
    } else if (
      (item.type === "other" || item.type === "crime_briefing")
      && item.mayor_quotes
      && item.mayor_quotes.length
      && re
    ) {
      // Press release in default mode: prefer a Mamdani-quote-bearing snippet
      // when the term appears in one of his quotes; otherwise fall through to
      // full-text snippet (we won't pretend it's his words).
      const quoteMatch = item.mayor_quotes.find((q) => {
        const r = new RegExp(re.source, re.flags);
        return r.test(q);
      });
      snipText = quoteMatch ? `"${quoteMatch}"` : (item.text || "");
    } else {
      snipText = item.text || item.snip || "";
    }
    snip.innerHTML = makeSnippet(snipText, re);
    }

    const actions = document.createElement("div");
    actions.className = "result-actions";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = mayorOnly ? "Read mayor's words" : "Read full text";
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleExpand(li, item, re, toggle, mayorOnly);
    });
    actions.append(toggle);
    if (item.type === "video") {
      // Video items: only YouTube link, with timestamp jump if a match was found.
      const yt = document.createElement("a");
      yt.href = ytUrlWithTimestamp(item, re);
      yt.target = "_blank";
      yt.rel = "noopener";
      yt.textContent = re ? "Watch on YouTube at first match ↗" : "Watch on YouTube ↗";
      actions.append(yt);
    } else {
      const ext = document.createElement("a");
      ext.href = item.url;
      ext.target = "_blank";
      ext.rel = "noopener";
      const srcKey = item.source || "nyc.gov";
      const linkLabel = SOURCE_LINK_LABEL[srcKey]
        || (AGENCY_SOURCES.includes(srcKey) ? "Read release" : "View source");
      ext.textContent = linkLabel + " ↗";
      actions.append(ext);
      // If this nyc.gov event also has a YouTube video, expose it.
      // A merged video was matched on its words, so it wins over a link matched
      // on title alone, and its captions let the link jump to the first match.
      const videos = item._videos || (item.youtube_url ? [item] : []);
      videos.forEach((v, i) => {
        const yt = document.createElement("a");
        yt.href = ytUrlWithTimestamp(v, re);
        yt.target = "_blank";
        yt.rel = "noopener";
        const jumps = yt.href.includes("&t=");
        yt.textContent = (i ? "Watch another upload" : "Watch on YouTube") +
          (jumps ? " at first match ↗" : " ↗");
        actions.append(yt);
      });
    }

    const cal = calendarLink(item);
    if (cal) actions.append(cal);
    const spot = mapLink(item);
    if (spot) actions.append(spot);

    rowEl.append(meta, title, snip, actions);
    rowEl.addEventListener("click", () => toggleExpand(li, item, re, toggle, mayorOnly));
    li.appendChild(rowEl);
    return li;
  }

  // Link from an archive item to its place in the "Where he's been" tab.
  function mapLink(item) {
    const url = ONMAP && [item.url, ...(item._videos || []).map((v) => v.url)].find((u) => ONMAP[u]);
    if (!url) return null;
    const a = document.createElement("a");
    a.href = "?view=places";
    a.textContent = `On the map: ${ONMAP[url]}`;
    a.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setView("places");
      document.dispatchEvent(new CustomEvent("vc:showvisit", { detail: url }));
    });
    return a;
  }

  // Link from an archive item to the mayor's calendar for that day: to the matching
  // entry's time when the item records a calendar event, else to the day itself.
  function calClock(m) {
    const h = Math.floor(m / 60) % 24, mm = m % 60;
    if (h === 12 && mm === 0) return "noon";
    return ((h % 12) || 12) + (mm ? ":" + String(mm).padStart(2, "0") : "") + (h < 12 ? " a.m." : " p.m.");
  }
  function calendarLink(item) {
    if (!CAL || !item.iso_date || item.iso_date < CAL.from || item.iso_date > CAL.to) return null;
    const hit = CAL.items[item.url];
    const a = document.createElement("a");
    a.href = CAL_PAGE + "#" + item.iso_date;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = hit
      ? `On the mayor's calendar at ${calClock(hit[0].s)} ↗`
      : "The mayor's calendar that day ↗";
    if (hit) a.title = "Calendar entry: " + hit.map((h) => h.t).join("; ");
    a.addEventListener("click", (e) => e.stopPropagation());
    return a;
  }

  // Render one paragraph-block of body text. A block whose lines are mostly
  // " | "-delimited (the pipe-row form the NYPD scraper emits for crime-stat
  // grids) becomes a real <table>; everything else stays a <p>. Input is
  // already escaped/highlighted, so cell contents are inserted as-is.
  function blockToHtml(block) {
    const lines = block.split(/\n/);
    const pipeLines = lines.filter((l) => l.includes(" | "));
    if (lines.length >= 2 && pipeLines.length >= 2 && pipeLines.length >= lines.length - 1) {
      const trs = pipeLines.map((l, idx) => {
        const tag = idx === 0 ? "th" : "td";
        const cells = l.split(" | ").map((c) => `<${tag}>${c.trim()}</${tag}>`).join("");
        return `<tr>${cells}</tr>`;
      });
      return `<table class="stat-table">${trs.join("")}</table>`;
    }
    return `<p>${block.replace(/\n/g, "<br />")}</p>`;
  }

  function toggleExpand(li, item, re, toggle, mayorOnly) {
    const existing = li.querySelector(".expanded");
    if (existing) {
      existing.remove();
      toggle.textContent = mayorOnly ? "Read mayor's words" : "Read full text";
      return;
    }
    if (!TEXT_READY) {
      if (toggle.disabled) return; // already waiting
      toggle.disabled = true;
      toggle.textContent = "Loading full text…";
      loadText()
        .then(() => {
          toggle.disabled = false;
          toggleExpand(li, item, re, toggle, mayorOnly);
        })
        .catch(() => {
          toggle.disabled = false;
          toggle.textContent = "Could not load. Try again";
        });
      return;
    }
    const div = document.createElement("div");
    div.className = "expanded";

    let count = 0;
    const seg = (text) => {
      let body = text || "";
      if (re) {
        body = body.replace(re, (m) => {
          count++;
          return `<mark>${escapeHtml(m)}</mark>`;
        });
      } else {
        body = escapeHtml(body);
      }
      return body
        .split(/\n{2,}/)
        .map(blockToHtml)
        .join("");
    };

    let html = "";

    if (mayorOnly) {
      // Render only the Mayor's lines (or his quotes from a press release).
      if (item.speakers && item.speakers.length) {
        const mayorLines = item.speakers.filter((s) => s.is_mayor);
        if (mayorLines.length === 0) {
          html += seg(item.mayor_text || "");
        } else {
          mayorLines.forEach((s) => {
            html += `<div class="turn turn--mayor"><p class="turn-speaker">${escapeHtml(s.speaker)}</p>${seg(s.text)}</div>`;
          });
        }
      } else if (item.mayor_quotes && item.mayor_quotes.length) {
        item.mayor_quotes.forEach((q) => {
          html += `<div class="turn turn--mayor turn--quote">${seg("“" + q + "”")}</div>`;
        });
      } else {
        html += seg(item.mayor_text || item.text || "");
      }
    } else if (item.speakers && item.speakers.length) {
      // Full transcript with speaker labels per turn.
      item.speakers.forEach((s) => {
        const cls = "turn" + (s.is_mayor ? " turn--mayor" : "");
        html += `<div class="${cls}"><p class="turn-speaker">${escapeHtml(s.speaker)}</p>${seg(s.text)}</div>`;
      });
    } else {
      html += seg(item.text || "(No body text was extracted for this item.)");
    }

    div.innerHTML = html;

    if (re && count > 0) {
      const cnt = document.createElement("div");
      cnt.className = "match-count";
      cnt.textContent = `${count} match${count === 1 ? "" : "es"} highlighted${mayorOnly ? " in mayor's words" : ""}.`;
      div.prepend(cnt);
    }
    li.appendChild(div);
    toggle.textContent = "Hide";
  }

  function makeSnippet(text, re) {
    if (!text) return "<span class='ellipsis'>(No body text.)</span>";
    if (!re) {
      const s = text.slice(0, 240).replace(/\s+/g, " ").trim();
      return escapeHtml(s) + (text.length > 240 ? "<span class='ellipsis'>…</span>" : "");
    }
    const flat = text.replace(/\s+/g, " ");
    // Prefer the longest match (phrases beat single tokens) so the snippet
    // centers on "vital city" rather than the first standalone "city".
    const flatRe = new RegExp(re.source, re.flags);
    let bestMatch = null;
    let m;
    while ((m = flatRe.exec(flat)) !== null) {
      if (!bestMatch || m[0].length > bestMatch[0].length) bestMatch = m;
      if (m[0].length === 0) flatRe.lastIndex++;
      // Cap iterations so we don't scan a 50K-word body forever.
      if (flatRe.lastIndex > 30000) break;
    }
    if (!bestMatch) {
      return escapeHtml(flat.slice(0, 240)) + "<span class='ellipsis'>…</span>";
    }
    const idx = bestMatch.index;
    const start = Math.max(0, idx - 120);
    const end = Math.min(flat.length, idx + 200);
    const before = start > 0 ? "<span class='ellipsis'>…</span>" : "";
    const after = end < flat.length ? "<span class='ellipsis'>…</span>" : "";
    return before + highlight(flat.slice(start, end), re) + after;
  }

  function highlight(s, re) {
    if (!s) return "";
    if (!re) return escapeHtml(s);
    let out = "";
    let last = 0;
    const r = new RegExp(re.source, re.flags);
    let m;
    while ((m = r.exec(s)) !== null) {
      out += escapeHtml(s.slice(last, m.index)) + "<mark>" + escapeHtml(m[0]) + "</mark>";
      last = m.index + m[0].length;
      if (m[0].length === 0) r.lastIndex++;
    }
    out += escapeHtml(s.slice(last));
    return out;
  }

  function ytUrlWithTimestamp(item, re) {
    const base = item.youtube_url || item.url;
    if (!re || !item.video_segments || !item.video_segments.length) return base;
    // Find first segment whose text matches the highlight regex.
    const r = new RegExp(re.source, re.flags);
    for (const seg of item.video_segments) {
      r.lastIndex = 0;
      if (r.test(seg.text || "")) {
        const t = Math.max(0, Math.floor(seg.t || 0) - 2);
        return base + (base.includes("?") ? "&" : "?") + "t=" + t;
      }
    }
    return base;
  }

  function escapeHtml(s) {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatRange(items) {
    const isos = items.map((i) => i.iso_date).filter(Boolean).sort();
    if (!isos.length) return "an empty range";
    return `${prettyDate(isos[0])} through ${prettyDate(isos[isos.length - 1])}`;
  }

  function prettyDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    return `${months[m - 1]} ${d}, ${y}`;
  }

  function formatGenerated(s) {
    if (!s) return "unknown";
    const d = new Date(s);
    if (isNaN(d)) return s;
    return d.toLocaleString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
      .replace(/ at |, (?=\d+:)/, " at ").replace(" AM", " a.m.").replace(" PM", " p.m.");
  }
})();
