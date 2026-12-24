# Methodology

This page describes every number, filter and classification rule the archive
uses.

## What this is

A searchable archive of the Mamdani administration on the record since he took
office on January 1, 2026. At its center is Mayor Zohran Kwame Mamdani's own
public record — speeches, press conferences, prepared remarks and statements
from the mayor's office, and his interviews. Around that it adds the
**press releases of New York
City's agencies**, so the same box searches the whole administration. Every item is dated on or after January 1, 2026, and is
labeled by source, type and reliability.

## Source

The archive draws from several sources. The bulk is the mayor's office's own
published record; the rest are outside transcripts of the mayor's interviews.
**Every item is tagged
with its `source` and a `reliability` level**, and the page lets you filter by
reliability.

### Reliability levels

| Level | Meaning | Sources |
|-------|---------|---------|
| **Official transcript** | A transcript the producing institution published as an official record. | nyc.gov |
| **Published transcript** | A human-prepared transcript published by a news outlet (rush-deadline radio transcripts, NPR's posted transcripts, human YouTube captions). | NPR, WNYC, manually-captioned videos |
| **Auto-caption** | Machine-generated closed captions. May contain errors. | C-SPAN closed captions, auto-captioned videos |
| **Press release** | A press release published by an agency &mdash; a written summary plus attributed quotes, **not** a verbatim transcript of an event. | City-agency press releases; NYPD crime-statistics briefings |

### Per-source detail

- **nyc.gov** (official) — `https://www.nyc.gov/mayors-office/news/`, the mayor's
  Office news page. No public RSS, but the listing is backed by a JSON endpoint
  at `/bin/nyc/articlesearch.json`; we page through it with `fromDate=2026-01-01`
  and fetch each article's full body via its component model JSON
  (`<path>.model.json`). This includes transcripts the office *reposts* of
  friendly media hits (e.g. WNYC, "The View").
- **YouTube** — the mayor's office channel (`@NYCMayorsOffice`), read across all
  three of its tabs: `/videos`, `/streams` (livestreamed press conferences and
  events) and `/shorts`. Videos with an nyc.gov twin get a "Watch" link;
  produced clips with no twin are added with their captions (human → published,
  auto-generated → auto-caption). Each run reconciles the channel against the
  corpus and records the result in `youtube_coverage` (see [Known
  limits](#youtube-coverage)).
- **NPR** (published) — interview transcripts at `npr.org/transcripts/<id>`,
  parsed into speaker turns.
- **WNYC** (published) — the Brian Lehrer Show's "Ask the Mayor" and related
  segments. These are the *raw* rush-deadline radio transcripts (with caller and
  host framing), distinct from the cleaned versions the mayor's office reposts.
  Discovered both from a curated seed list and the show's RSS feed.
- **C-SPAN** (auto-caption) — closed-caption transcripts from the C-SPAN Video
  Library. C-SPAN's search is JavaScript-rendered and its servers bot-block
  aggressively, so coverage here is opportunistic and seeded by hand; a blocked
  fetch is skipped, never recorded as an empty transcript.
- **NYPD** (press release) — the NYPD's monthly, quarterly and year-end
  **crime-statistics briefings**, from the department's newsroom
  (`nyc.gov/site/nypd/news/`). These are included because the mayor attends only
  some of these briefings; the ones he attends are transcribed on the mayor's
  Office site (and are already in this archive), but for the rest **there is no
  public transcript** — the NYPD's own briefing videos carry no captions. What
  the NYPD publishes for every briefing is a press release: a statistical
  write-up plus attributed quotes from Police Commissioner Jessica Tisch (and
  sometimes the mayor). So these items are clearly labeled **"press release &mdash;
  not a verbatim transcript,"** and they carry no speaker turns. The headline is
  shown in sentence case (the source publishes them in all-caps); the wording and
  body text are otherwise unchanged. Scope is **crime-statistics briefings only** —
  gun-removal, strategy and other public-safety announcements are not included.
  The newsroom listing is a session-gated JavaScript widget that can't be fetched
  headless, so releases are found by walking the department's release numbers (see
  City agencies, below). A release is labeled a crime briefing if it carries the
  crime-category table, or if its headline begins "NYPD announces" and its opening
  gives the citywide major-crime figure. Any genuine mayor quote inside a release is
  still extracted, so it surfaces under "Only the mayor's words." These are
  keyword-searchable and topic-tagged but kept out of the plain-language
  (semantic) index. They are also **excluded from the "Mayor &amp;
  Police Commissioner Tisch together" featured filter**, because a press release
  is not evidence the two were at the same event.
- **City agencies** (press release) — the press releases of New York City's
  *agencies* (as distinct from City Hall), so the archive is a citywide search. The mayor's words remain the center: every
  agency release is scanned for quotes attributed to him, which surface under
  "Only the mayor's words," and the default views and featured filters stay
  mayor-focused. Agency releases are labeled **"press release — not a verbatim
  transcript,"** filterable individually under **Source / agency**, and kept
  out of the plain-language semantic index.

  *How they're crawled.* Agency newsrooms run on an older content management system. `scrape_agencies.py` uses two strategies, configured
  in `agencies.json`:
  - **Numeric:** most newsrooms give each release a numeric, year-scoped URL id,
    and requesting `/site/<agency>/news/<id>/x` redirects to the canonical
    article — so the crawler walks each agency's ids upward until a run of
    misses. The highest id seen per agency is remembered in the corpus so daily
    refreshes are incremental. Some releases skip ahead or break the numbering,
    so for every numeric agency except the NYPD the crawler also reads the
    newsroom's own listing and adds any press release the walk did not reach.
  - **Index:** a second group uses slug URLs (no numeric id) on a different page
    template (`ls-col-body`). For these the crawler scrapes the agency's
    press-release **index page** for release links and parses each; the article
    body, which has no clean wrapper there, is bounded by the dateline and the
    page footer; the release is dated by its dateline, or failing that by the
    first date on the page that is not in the future; and the headline is taken from the page `<title>`.
  - **Legacy /html:** a few agencies (notably DOT) are on an older static
    `/html/.../pr2026/*.shtml` site with different markup again. The crawler
    scrapes their static press-release index for links and parses the
    `agency-content` body (headline from the page subtitle, ending at the
    `###` release marker).

  Thin "in the news" stubs (a headline plus an external media link, no body) are
  skipped, as are releases under 25 words. ALL-CAPS headlines are shown in
  sentence case; wording and body are otherwise unchanged.

  *Agencies currently included:* **NYPD, Fire (FDNY), Sanitation (DSNY), Housing
  Preservation &amp; Development (HPD), Environmental Protection (DEP), Consumer
  &amp; Worker Protection (DCWP), Children's Services (ACS), Citywide
  Administrative Services (DCAS)** (numeric), plus **Health (DOHMH), Homeless
  Services (DHS), Small Business Services (SBS), Taxi &amp; Limousine (TLC),
  Immigrant Affairs (MOIA) and Media &amp; Entertainment (MOME)** (index), plus
  **Transportation (DOT)** (legacy /html). This is an expanding set determined by
  a one-time discovery sweep of every city agency. Still out: a few agencies
  whose index pages are themselves JavaScript-rendered (e.g. HRA, Law, Finance,
  Investigation) and agencies on separate websites (Parks, Schools, NYCHA,
  Health + Hospitals) or outside the mayoral administration (Comptroller, Public
  Advocate).
- **Curated seeds** — outside sources can't be fully auto-discovered (their
  search pages are JavaScript-rendered and bot-gated), so known appearances are
  listed in `external_sources.json`. Adding an entry there ingests it on the next
  refresh.

We do not modify transcript text. Punctuation, spelling and capitalization match
what each source published; auto-captions are labeled as such because they can
contain transcription errors.

## Refresh cadence

The scrapers run twice a day, at 11:00 and 20:00 UTC (6&nbsp;a.m. and 3&nbsp;p.m.
Eastern in winter, an hour later in summer). GitHub, which hosts the job, sometimes
starts it hours late. New articles are appended; existing entries are not re-fetched. The
"Last refreshed" timestamp at the top of the page reflects the last run.

## Classification

Each item is assigned a single type from the title. The mayor's office publishes
many speeches under a `Transcript:` prefix (the as-delivered version), so we
strip that prefix first and let the rest of the title drive classification.
Order matters — speech rules run before press-conference rules so that
"Transcript: Mayor Mamdani Joins Bernie Sanders to Deliver Remarks" is filed
as a speech, not a press conference.

| Type                          | Rule (after stripping `Transcript:` / `ICYMI:` / `Watch:` prefix) |
|-------------------------------|-------------------------------------------------------------------|
| Speech &amp; prepared remarks | Title contains "Delivers Remarks", "Delivers Address", "Delivers Speech", "Delivers Keynote", "Remarks as Prepared", "Prepared Remarks", "100 Day Address", "Inaugural Address", "Eulogy", or similar |
| Press conference              | Title contains "Holds Press Conference", "Holds Media Availability", "Press Briefing", or any other `Transcript:` item that didn't match a more specific rule |
| Media appearance              | Title contains "Appears on", "Appears Live on", "Hosts Town Hall", or "Interview" |
| Statement                     | Title begins with "Statement from", "Statement by", or contains "Mamdani Statement" |
| Op-ed                          | The body shows the Mayor's Office reposting an outside opinion piece ("in a new opinion piece," "read the full piece in&hellip;"). **Only the summary + a link are captured** — the verbatim op-ed lives at the outlet (copyright). Detected from the body, not the title. |
| Ceremony / public event       | Title contains "Ceremony", "Memorial", "Wreath Laying", "Ribbon Cutting", "Groundbreaking" |
| Executive order               | Title contains "Executive Order"                                  |
| Video                         | A YouTube clip with no nyc.gov twin (assigned by the YouTube scraper) |
| NYPD crime briefing           | An NYPD crime-statistics press release (assigned by the NYPD scraper, not by title) |
| Agency press release          | A city-agency press release (assigned by the agency crawler, not by title) |
| Press release (other)         | Everything else &mdash; mayor's office staff-written announcements |

Interviews captured from outside outlets (NPR, WNYC, C-SPAN) are filed as
**Media appearances**.

By default the search covers everything except staff-written press releases and
executive orders: speeches, press conferences, media appearances, statements,
ceremonies, videos and NYPD crime briefings. Toggles add the
press releases and executive orders, or narrow to any subset.

### What this misses

- **Spontaneous remarks** the mayor's office didn't transcribe (gaggles, off-
  the-cuff comments at events, etc.) are not in the archive at all. We can
  only index what the mayor's office publishes.
- **Press releases written by staff** quote the mayor in blocks but are not
  end-to-end his words. They sit in the "Other news" bucket. Searching with
  that toggle on will surface his quoted lines along with the surrounding
  staff-written framing.
- **Embargoed and internal memos** are not published and therefore not here.
- **Social media posts** are not in scope. The mayor's X account
  (`x.com/NYCMayor`) reposts much of the video content, but X's timeline is
  rendered behind authentication and cannot be read without a paid API tier, so
  it is not a source here. Video posted there is generally also on the YouTube
  channel, which is covered in full.

<a id="youtube-coverage"></a>
### YouTube coverage, and how it is checked

Between April 29 and July 22, 2026, YouTube ingestion silently stopped: YouTube
began rejecting the video-metadata requests, and the scraper could not tell
that failure apart from "the channel has nothing new," so the daily refresh
reported success while adding nothing. Roughly three months of video went
unindexed. It has been backfilled.

Three checks now flag a repeat:

1. The scraper reads every channel tab, not just `/videos`. `/streams` — where
   livestreamed press conferences land — holds most of the channel and had
   never been read.
2. A run that resolves no videos at all is treated as a failure, not an empty
   channel, and turns the scheduled build red.
3. Every run reconciles the channel listing against the corpus and writes
   `youtube_coverage` into `data/corpus.json`, naming any video that is present
   on the channel but absent from the archive.

Two limits remain. YouTube rate-limits caption requests, so a large backlog
drains over several runs rather than one; affected videos are retried, never
dropped. And videos with captions disabled cannot be transcribed at all — they
stay listed as unaccounted.

<a id="merged-videos"></a>
### When a video and a transcript record the same event

City Hall often posts a video of an event and, later, an official transcript of
it. The archive shows these as one entry, the official transcript, with a link to
the video. They are paired by comparing what was said: a YouTube item is merged
when it and an nyc.gov transcript are dated within seven days of each other and
at least half of the four-word sequences in each also appear in the other. Merged
events count once in every total, theme and word count.

Two kinds of overlap are left as separate entries: a long event video that
contains one short transcribed speech, because it also holds what other people
said, and a short clip cut from a longer speech.

Official transcripts tend to leave out small talk and logistics that the
captions pick up. Once a video is merged, search reads the official transcript
only, so those asides no longer turn up. The captions remain in
`data/corpus.json`.

## Search

There are two search modes, toggled at the top of the page.

### Keyword (default)

- The page first shows a small list (titles, dates and opening lines), then loads
  the full text behind it. A search made before the text arrives waits for it.
- Query terms are matched against each item's title and full body text, in your
  browser.
- Multiple words are combined with AND.
- Words and quoted phrases match from the start of a word: "rent" finds "rents"
  and "rental" but not "parent" or "different." The month-by-month chart and the
  topic-button counts follow the same rule.
- "Childcare," "child care" and "child-care" are treated as one term.
- Spelling must be right; a misspelled word finds nothing.
- Results are sorted by date (newest first) by default; toggle to relevance to
  rank by match strength, scored with
  [MiniSearch](https://github.com/lucaong/minisearch) (a match in the title counts
  three times as much).

### Plain language (semantic)

This mode lets you ask a question in ordinary words and ranks passages by
**meaning** rather than exact wording, so "how will buses become free?" can
surface relevant remarks even when they never use those words.

- Each item's body is split into passages of roughly 900 characters (paragraph
  boundaries first, with very long paragraphs split on sentence boundaries).
- Every passage is converted to a 384-number vector ("embedding") using the
  open-source [gte-small](https://huggingface.co/Xenova/gte-small) model. These
  vectors are precomputed once (see `build_embeddings.mjs`), quantized to 8-bit
  integers to keep the file small, and stored in `data/embeddings.json` alongside
  each passage's location in the source text and the corpus's average vector.
- When you type a question, the **same model runs in your browser** (loaded once
  from a public CDN, about 35&nbsp;MB, then cached) and converts your question to
  a vector. We subtract the corpus average from every vector first &mdash; without
  that step, all of these speech passages look similar to each other and the
  topical signal is lost. Passages are then ranked by cosine similarity; the
  best-matching passage per document is shown.
- Everything runs on your device. **No query ever leaves your browser**, there is
  no server, no external search API and no cost &mdash; the same reason the
  archive can stay a free, static page.
- The type, date and "only the mayor's words" filters still apply. Results below
  a minimum similarity are dropped, and the top 50 are shown, closest match first; "Sort by" can switch them to
  newest first.
- Limitation: semantic relevance is approximate. It is good at finding passages
  that are *about* a topic, but for exact phrases or names, keyword mode is more
  precise.

## Featured filters

<a name="appeared-together"></a>

### Mayor &amp; Police Commissioner Tisch together

The **Featured** chip under the search box restricts the archive to events where
Mayor Mamdani and Police Commissioner Jessica Tisch *appeared together* &mdash;
not merely items where her name comes up. It is recomputed in your browser from
the day's corpus, so the count tracks the daily refresh.

An item qualifies if any one of these is true:

1. **Tisch has her own speaking turn** in the transcript (the parsed speaker list
   includes a "Commissioner Tisch" / "Police Commissioner Jessica Tisch" turn).
2. **The headline pairs the two**, e.g. "Mayor Mamdani and Commissioner Tisch
   Announce&hellip;" or "Mayor Mamdani Joins NYPD Commissioner Jessica S. Tisch&hellip;",
   or the item is a **joint statement**.
3. **The mayor is present and his remarks place her at the event** &mdash; a
   mention of Tisch within about 90 characters of language such as "joining me,"
   "with us today," "joined by," or a thank-you to her for being there.

To avoid false positives, the filter **excludes**:

- **Passing references**: a reporter's question about Tisch, "I'm in constant
  communication with Commissioner Tisch," news recaps discussing something she
  said elsewhere, or appointment press releases that merely name her.

Limitation: this is a published rule, not human curation. It can miss an event
where she was present but unnamed in the text, and the boundary between "present"
and "discussed" is occasionally a judgment call. Each match links to its full
source so you can confirm. As of the latest refresh it flags roughly a dozen
events from January 2026 onward.

## Trends &amp; themes

The **Trends &amp; themes** tab summarizes *what* the mayor talks about and how
that changes month to month. The method is fully published and uses no
machine-learning model or API.

### How items are tagged

- Each item is scanned for the keywords listed below. A keyword counts only as a
  **whole word**, case-insensitively, so "rent" does not match "different" and
  "ICE" does not match "price".
- An item is tagged with a theme when that theme is hit **three or more times**,
  **or** when **two or more different keywords** from its list appear. A single
  passing mention is not enough &mdash; this stops a wide-ranging press conference
  from being tagged with every theme it grazes.
- We then keep only an item's **top three** themes (by number of hits), so the
  chart reflects what an event was mainly about. About one in five items match no
  theme strongly and are left untagged.
- A bar's height is the **count of items** tagged with each theme that month; an
  item can count toward up to three themes, so columns can total more than the
  number of items that month. The most recent month is partial (month-to-date).

### The full keyword list

This is the entire lexicon. It is editorial, not exhaustive &mdash; it covers the
recurring policy themes of this administration, and it can be extended. The live
version is in `build_topics.mjs` and `data/topics.json`.

| Theme | Keywords (whole-word, case-insensitive) |
|-------|------------------------------------------|
| Housing & rent | rent, rent freeze, rent-stabilized, rent stabilized, housing, affordable housing, NYCHA, public housing, CityFHEPS, FHEPS, eviction, evicted, landlord, tenant, tenants, Section 8, housing voucher, homeless, homelessness, shelter |
| Transit & buses | subway, subways, bus, buses, free buses, fare, fares, MTA, transit, congestion pricing, straphangers, commute, commuters |
| Public safety | police, NYPD, officers, crime, shooting, shootings, gun, guns, public safety, precinct, violence, violent, homicide, subway safety, police commissioner |
| Immigration | ICE, immigrant, immigrants, immigration, deportation, deport, deported, asylum, sanctuary, migrant, migrants, undocumented |
| Child care & schools | child care, childcare, universal childcare, day care, daycare, pre-K, 3-K, schools, public schools, students, teachers, CUNY, education, DOE, Department of Education |
| Cost of living | affordability, affordable, cost of living, groceries, grocery, city-owned grocery, prices, working-class, working class, minimum wage, living wage, wages, cost-of-living |
| Jobs & labor | union, unions, labor, workers, worker, prevailing wage, jobs, hiring, apprenticeship, collective bargaining, DC 37, unionized |
| Health & food | health, hospital, hospitals, mental health, Medicaid, Medicare, SNAP, food assistance, food stamps, public health, health care, healthcare, overdose |
| Federal & Trump | Trump, federal government, Washington, White House, the administration, federal funding, federal cuts, DOJ, Department of Justice, tariffs, Congress |
| Albany & the state | Albany, Hochul, Governor, state legislature, New York State, state budget, state lawmakers, the legislature, assembly, state senate |
| Budget & taxes | budget, taxes, tax, revenue, fiscal, deficit, millionaire, millionaires, spending, comptroller, tax the rich |
| Climate & environment | climate, environment, emissions, clean energy, renewable, extreme heat, flooding, resilience, green, solar, Local Law 97 |

### The monthly digest

For each month, the digest lists that month's leading themes and shows **verbatim
quotes from the mayor** under each. Quote selection is deterministic and
extractive &mdash; we never paraphrase, summarize or generate text:

- Candidates are the mayor's attributed quotes inside press releases plus his own
  transcript turns, split into sentences and limited to a readable length
  (roughly 60&ndash;320 characters).
- Each candidate is scored by how many of the theme's keywords it contains; the
  highest-scoring, then shortest, one or two are shown, with near-duplicates
  removed. Every quote links to its source on nyc.gov.

### What this misses

- Keyword tagging catches a theme only when one of the listed words appears. A
  remark about housing that never uses a housing keyword will be missed, and a
  theme outside the list is not tracked at all.
- A keyword can occasionally land in an unrelated context (for example, "green"
  meaning a color rather than the environment). The multi-hit threshold reduces
  but does not eliminate this.
- The digest surfaces *representative* quotes by keyword density, not the single
  most newsworthy line; treat it as a starting point, then read the full items.

<a name="language"></a>

## How the mayor speaks: word cloud &amp; signature phrases

The "How the mayor speaks" panel on the Trends &amp; themes page is built by
`build_topics.mjs` and refreshed on the same daily schedule. Both halves are
computed **only over the mayor's own words** &mdash; the `mayor_text` field,
which holds his transcript turns and the quotes attributed to him inside press
releases, and **never** reporters' questions or other speakers. As of the last
build that is roughly 410,000 words across about 550 items. Nothing here uses a
model or any paid service; it is plain word-counting you can reproduce.

### Words he uses most (word cloud)

- We tokenize the mayor's words, lowercase them, and count how often each word
  appears. The 110 most frequent are shown, sized by the **square root** of
  their count (so the single most common word doesn't dwarf the rest) and shaded
  in three tiers by rank.
- Before counting we remove a **published stop-word list** &mdash; common
  function words ("the," "and," "to"), filler ("really," "actually," "like"),
  bare numbers, and a few artifacts such as "york" (which only ever appears
  inside "New York"). The full list is in `build_topics.mjs`.
- This is raw frequency, **not** a distinctiveness measure: it shows what he says
  a lot, not what he says more than other politicians. A word can also carry more
  than one meaning.

### Phrases he returns to (signature phrases)

- We start from a **published candidate list** of recurring expressions (in
  `build_topics.mjs`, and echoed in `topics.json` as `language.phrase_candidates`),
  seeded from the most common two-to-four-word sequences in his remarks plus his
  known refrains.
- For each phrase we count its exact occurrences and the number
  of **separate events** he used it in. A phrase is shown only if he used it
  across at least **8 different events** (and at least 10 times total), so one
  memorable speech can't put a phrase on the list. Phrases are ordered by event
  spread.
- Each phrase shows a **verbatim example sentence** from his own words, linked to
  its source. Nothing is paraphrased.

### Matching the counts on screen

Clicking any word or phrase runs a live "only the mayor's words" search for it
across the whole administration (all types, all agencies). Because his quotes
inside agency press releases count as his words, that search returns the same
total shown on the card &mdash; e.g. "far too long" reads *44 events* and the
search returns 44 items. The candidate list is deliberately conservative: a phrase
he repeats that we didn't list won't appear, so treat the panel as a
sample of his rhetoric, not an exhaustive ranking.

<a name="schedule"></a>

## The mayor's public days (public-schedule analysis)

The "Public schedule" tab summarizes the mayor's announced public events.

- **Source.** The daily *"PUBLIC SCHEDULE FOR MAYOR ZOHRAN KWAME MAMDANI"*
  advisories the Mayor's Press Office emails to the press
  (`NYCMayorsPressOffice@updates.cityhall.nyc.gov`). These are not posted on
  nyc.gov in a machine-readable form, so the data is drawn from the emails
  themselves. `parse_schedules.py` strips each email, isolates the itemized
  "Press Schedule" block, and extracts one record per event: time, title, a
  keyword-based event type, location (when an address is given), whether it is
  open or closed to press, whether the mayor takes questions, and whether it is
  streamed.
- **Press access is read from the advisory's exact wording.** Each event is placed in one bucket by the strongest signal:
  *Open to all press* ("open to press" with no caveat); *RSVP / press-office
  clearance* ("media interested in attending must RSVP / register"); *Limited —
  space-constrained* ("space constraints," "does not guarantee entry," "cameras
  will not be permitted"); *Footage provided* ("footage will be pooled / sent");
  *Closed to press*; *Broadcast / remote* (a TV or radio hit or livestream, where
  in-person access does not apply); or *Not specified* (no press note given). A
  closed/footage note outranks a space limit, which outranks a plain RSVP, which
  outranks a plain "open." The keyword rules are in `parse_schedules.py`.
- **These are plans, not attendance.** Every advisory is headed *"FOR PLANNING
  PURPOSES ONLY."* It is what the office *announced*, issued the day before or
  morning of. Events can move or be cancelled; the mayor may add stops not on the
  public schedule. Treat this as the planned public calendar, not a confirmed log
  of what happened.
- **Coverage is a growing sample.** The office does not issue an
  advisory every day, and this archive currently holds the subset that have been
  processed — **not every day of the administration.** The on-page banner always
  states the exact date range and day count. Percentages (open to press, takes
  questions, streamed) are shares of the events in that sample. Because coverage
  is uneven across time, we do **not** chart events-per-week trends, which gaps
  would distort.
- **Known limits.** Event-type tags come from a keyword list and can misfile an
  unusual event. Location parsing is best-effort — many events list only a venue
  name or no address, so location/borough are shown only when clearly given.
  When the office sends an "UPDATED" schedule for a day, we use the updated one.
- **Refresh.** Unlike the rest of the site (which a GitHub Action rebuilds from
  public web sources), this dataset comes from email and is updated separately as
  new advisories are added.

<a name="places"></a>

## Where the mayor has been (map of stops)

The "Where he’s been" tab shows the mayor’s known stops since Jan. 1, 2026 (414 stops at 360 places
as of Dec. 24, 2026), with a timeline that plays them in order. The data is in
`data/visits.json`, built by `visits/build_visits.py`.

- **Three sources, labeled on every stop.**
  - *Mayor’s calendar* (246 stops): his own daily calendar for March through June
    2026, released under the Freedom of Information Law and already published at
    [joshgreenman1973.github.io/experiments/mamdani-schedules](https://joshgreenman1973.github.io/experiments/mamdani-schedules/).
    Each stop links to its calendar page.
  - *Press schedule* (113 stops): the press office’s daily emailed advisory, for
    January, February and July through December. When the advisory gives no address
    but a transcript or release for the same event names the place, that is used.
    For 35 of these, the place came from a web search in December 2026: a news story,
    a photo caption or the organizer’s own listing for that event, linked as “Location.”
    A few of those listings confirm the venue and date but do not mention the mayor. Each
    quote was checked against the page, or read directly where a script could not open it.
  - *Transcript or release* (55 stops): on days with no advisory, or for events
    missing from one, a transcript, release or video caption that names the place.
    Each has the supporting quote in `visits/stops.json`. These quotes were found
    by an AI model, then checked word for word against the source by script.
- **Scheduled is not confirmed.** Calendars and advisories are plans. Events move
  or get canceled, and some stops are never announced.
- **Coverage is uneven, so months can’t be compared.** March through June comes
  from a full calendar, private meetings included. The other months hold only what
  was announced or transcribed. Roughly 75 in-person events announced in those months
  could not be placed and are not shown, along with four illegible or
  incomplete calendar entries. More dots in spring does not mean he traveled more.
- **What counts as a stop.** Anything outside City Hall and Gracie Mansion. Events
  at those two are left out, as are staff preparation sessions, holds, phone calls
  and video meetings. Back-to-back entries at one place are one stop. Places
  outside the city are listed beside the map, with the straight-line distance and
  direction from City Hall, and light up in date order when the timeline plays.
- **Placing the dots.** Addresses were located with the Department of City Planning’s
  GeoSearch and checked against street and borough. Corners come from the city’s street
  centerline file and parks from its parks file. The neighborhood is whichever 2020
  Neighborhood Tabulation Area contains the point, so its name may differ from
  the one residents use. A stop marked “dot is approximate” is known only to a
  street, park or neighborhood.
- **Wording.** Calendar titles are lightly edited to spell out abbreviations; the
  linked calendar page has the original.
- **Heat map.** The same stops, with each one spread over roughly the surrounding half
  mile and the overlaps added up. The scale is relative to the busiest spot in the
  current search and is compressed so quieter areas stay visible. It shows where known
  stops cluster, and spring weighs more because that calendar is complete.
- **Refresh.** An automated task reads the press office’s schedule emails on Mondays,
  Wednesdays and Fridays, when the computer it runs on is awake. An AI model decides what
  each event is and where it happened; a script then rejects any address that is not word
  for word in the email, a transcript or a published page, or that does not match a real
  address in that borough. Events with no findable location are left off and rechecked
  for 10 days. The tab shows how far the schedules have been checked.

<a name="press-qa"></a>

## Press Q&amp;A: every question and answer

The "Press Q&A" tab lists each question put to the mayor at an event whose
transcript City Hall published on nyc.gov, paired with the answer that
followed. It is built by `build_qa.py` from the same `data/corpus.json` the
rest of the site uses, and written to `data/qa.json`.

- **Scope: official transcripts only.** Items marked *official* (published by
  the Mayor's Office) and typed as press conferences, media appearances,
  speeches or ceremonies. Outside transcripts (NPR, WNYC, C-SPAN) and YouTube
  auto-captions are left out, as are events with no parseable speaker labels.
  An event counts only if it contains at least one question and at least one
  turn by the mayor.
- **How an exchange is cut.** The transcripts label press-event reporters
  "Question:" and broadcast interviewers by surname. A question turn opens an
  exchange; consecutive question turns (crosstalk, "two questions" split
  across lines) merge into one question; every turn after it &mdash; the
  mayor, a deputy mayor, a commissioner &mdash; is its answer, until the next
  question. Opening remarks before the first question are not exchanges. On
  air, a host's brief interjection mid-answer ("Right.", "Absolutely." &mdash;
  six words or fewer, no question mark) stays inside the answer rather than
  opening a new exchange.
- **Follow-ups are separate exchanges.** A reporter's follow-up gets its own
  entry. Each entry shows its position ("Question 4 of 17") and a *Show the
  exchanges around it* link that opens the two before and two after.
- **Who asked.** *Reporter* = a "Question:" turn at a press event. *Interviewer*
  = the host of a TV, radio or podcast appearance (including hits the scraper
  typed as press conferences whose titles name a station, e.g. "Mayor Mamdani
  on Bloomberg TV"). *Caller, audience or non-press host* = call-in listeners,
  town-hall audiences and the hosts of City Hall's own "Talk With the People"
  livestreams and forums (and the viewer questions they relay). These last are
  **hidden by default**, since they are not members of the press. In
  interviews the split is inferred: when one host clearly dominates (10+
  turns), a voice heard only once or twice is treated as a caller or guest.
  This can misfire on shows with rotating co-hosts.
- **Reporters are not named.** Official transcripts do not identify the
  reporter or outlet. Reporters sometimes name themselves at the start of a
  question, but this happens in well under 1% of questions &mdash; too rarely
  to support an outlet filter.
- **Who answered.** By default the tab shows exchanges in which the mayor
  spoke. Questions answered only by other officials (a deputy mayor, the
  police commissioner) are included with *Include questions only other
  officials answered*.
- **Text is verbatim.** Every question and answer paragraph is copied from the
  nyc.gov transcript without edits; the build is checked for this. Where City
  Hall's transcript carries "[inaudible]" or "[crosstalk]," so does the entry.
  Material after a release's closing "###" is dropped (one transcript carries
  a forwarded email containing a second copy of itself).
- **Themes** use the Trends lexicon, plus two themes common in press questions
  but absent from the Trends chart: *Israel, Gaza &amp; antisemitism* and
  *Politics &amp; elections*. An exchange gets every theme its question names,
  plus up to two in all from themes its answer dwells on (3+ hits or 2+
  distinct terms). About half of exchanges carry no theme; use keyword search
  for anything the lexicon misses.
- **Search.** Words narrow (AND) and match as word-beginnings ("evict" finds
  "evictions"); quoted phrases match exactly. *Look in* restricts matches to
  the question or the answer. *Download CSV* exports the current result set.
- **Known limits.** Speaker labels come from the scraper's parse of each
  transcript; a mislabeled turn in City Hall's transcript carries through.
  Short conversational turns on air can still surface as "questions." Counts
  shown on the tab are counts of exchanges, not of distinct reporters.

## Commitments

<a id="commitments"></a>The Commitments tab lists specific, checkable promises
the administration has made on the record: a concrete deliverable that someone
could later verify happened or didn't, such as a program launching, a rule
taking effect, a facility opening, a numeric target or a report being issued.
Goals and values ("make the city affordable") are left out, as is anything
already done when it was said.

**What is read.** The mayor's own words in press conferences, interviews,
speeches and event remarks (only his speaker turns, never reporters' or other
officials'), plus City Hall press releases, mayoral statements, op-eds and
executive orders. Agency press releases, NYPD crime briefings and video
captions are left out: the first two are not City Hall's own commitments, and
captions are not split by speaker, so the mayor's words can't be told apart.
Auto-caption transcripts are excluded for the same reason.

**How it is extracted.** Anthropic's Claude Sonnet 5.5 reads each item once
(`extract_commitments.py`) under written rules: include promises with
deadlines, numeric targets, executive-order directives and dated projects;
exclude aspirations, outcomes that depend on another government acting,
hypotheticals and event listings. For each commitment it copies the passage
that states it, writes a one-sentence summary and resolves the deadline. A
relative phrase is resolved against the item's date ("by the end of the year"
in March 2026 is December 2026; a season means its last month) and marked
"from …" on the page so the reader sees the phrase it came from. The archive
up to Oct. 8, 2026, was processed in one batch; new items are processed in
the daily refresh.

**How it is checked.** Every quote must appear word for word in the item it
came from (`build_commitments.py`). Matching ignores case, curly versus
straight quotes, dash style and spacing, nothing else, and the page shows the
passage as it appears in the source. A commitment whose quote can't be found is
dropped and listed in `data/commitments_rejected.json`; the tab's header gives
the count.

**Repeats.** The mayor makes the same promise many times. Within each theme,
the model is asked to group commitments that promise the same deliverable
(`group_commitments.py`). Every commitment must come back exactly once; one
that doesn't is kept on its own, so a grouping error can leave a repeat
unmerged but cannot drop a commitment. The same pass marks short-term
operations and logistics as routine (steps during a particular storm or heat
wave, parades and events, application windows, a rule's comment period,
promises to share details later). Routine items stay in the data
but are hidden on the page unless the reader asks for them. Each card leads with the most recently
stated deadline; when the deadline changed over time, the card lists each
date with the day it was said.

**Limits.** The summary and deadline are the model's reading and can be wrong;
the quote and the link are the record. A commitment can be missed, especially
one spread over several sentences or stated in an exchange with a reporter.
"Date passed" means only that the stated date is behind us. **The ledger does
not judge whether any promise was kept.** Spanish-language remarks are quoted
in Spanish with an English summary.

## Dates

Items are dated by when the mayor's office or YouTube posted them, which is usually the day of the event. Some transcripts are posted a day or more later. Where the item's own text or the mayor's daily calendar (the pages City & State obtained for March to June 2026, published as [a searchable calendar](https://joshgreenman1973.github.io/experiments/mamdani-schedules/)) shows the event happened earlier, the item is dated by the event and shows the posted date beside it. Eight items have been corrected this way; each is listed in [`date_corrections.json`](date_corrections.json) with its evidence, and the scraper applies them on every refresh. Interviews taped one day and aired the next keep the air date.

Items from March to June 2026 also link to the calendar for their day, and to the matching calendar entry when one was found; those matches were checked by hand.

## Data fields stored per item

| Field         | Description                                              |
|---------------|----------------------------------------------------------|
| `title`       | Full headline as published                               |
| `date`        | Publication date as written by the mayor's office        |
| `iso_date`    | ISO format (YYYY-MM-DD) of the publication date, or of the event when it is corrected (see Dates) |
| `posted_iso_date` | Publication date, only on items whose date was corrected |
| `date_note`   | Evidence for a corrected date                            |
| `type`        | Classification (see above)                               |
| `source`      | Where it came from: `nyc.gov`, `youtube`, `npr`, `wnyc`, `cspan` |
| `reliability` | `official`, `verified` (published), or `auto` (auto-caption) |
| `text`        | Plain-text body, paragraph breaks preserved              |
| `mayor_text`  | The subset of `text` attributable to the mayor himself (his speaker turns or attributed quotes); empty when he isn't a speaker |
| `word_count`  | Token count of `text`                                    |
| `url`         | Canonical URL at the source                              |

## Reproducibility

The scraper, frontend and this document are all in
[the project repository](https://github.com/joshgreenman1973/nyc-mamdani-transcripts).
Anyone can re-run `python3 scrape.py` to regenerate the nyc.gov portion of
`data/corpus.json` from scratch, using only the Python standard library &mdash;
no scraping dependencies, no API keys. The outside sources are added by
`python3 scrape_youtube.py` (mayor's office channel), and `python3 scrape_external.py`
(NPR, WNYC, C-SPAN, podcasts &mdash; seeded by `external_sources.json`).
Each appends to the same
corpus and is non-fatal, so a blocked source never breaks the others. To
regenerate the plain-language search vectors,
run `npm install` then `node build_embeddings.mjs`, which writes
`data/embeddings.json`. The embedding model downloads from a public model hub;
no API key or paid service is involved. To regenerate the theme tags, trend
matrix and monthly digest, run `node build_topics.mjs`, which writes
`data/topics.json` using only the Node standard library (no dependencies, no
model, no API). The daily refresh job rebuilds the vectors and the topic trends
automatically whenever the corpus changes.

## Independence

This is an independent archive. It is not affiliated with, endorsed by, or
operated on behalf of the mayor's office or the City of New York.
