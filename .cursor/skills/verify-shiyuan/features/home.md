# Home (一首诗就是整页)

The landing view is one poem in a vermilion frame, nothing else. `viewHome()` loads `data/site/home.json` (weighted pool; art-paired poems count double) plus `assets/art/index.json`, draws one id into `homeHist`, and paints `#view-home`. `?home=<id>` in the query string seeds the first poem (layout checks only). Opening the detail is the same overlay as poem-detail; the poem on screen must exist in the live data — never invent one.

## Sub-features

- `home-brand` — `.brand` is the three-site switch `诗渊 / 画匣 / 赴宴`; `a.here` (诗渊) links `#/`, the other two link out.
- `home-frame` — `a.frame#dailyMain` is the poem, `href="#/poem/<id>"`. Class decides the setting: `v4` / `v8` vertical (`writing-mode: vertical-rl`, one 句 per `<p>`, couplets split on ，。；？！), `h` horizontal (one data line per `<p>`), `h prose` for 文/赋. Vertical when ≤ 8 句 of ≤ 8 chars. `style="--n:<k>"` sizes the frame height. Last `<p class="attr">` is `朝代　作者　篇名`.
- `home-art` — if `assets/art/index.json` has a `poem` matching the id, `figure.daily-art` follows the frame; otherwise absent. Not a failure.
- `home-next` — `#dailyNext` (a bare `›`, aria-label 下一首) draws another id and re-renders. There is no previous button; `homeHist` is still kept.
- Header — `#viewTabs` has only 探索; `#search` has no placeholder; `#langToggle`, `#themeToggle` (44 px bordered squares).

## How to get to it (user POV)

Open the recorded origin (`http://127.0.0.1:$PORT/`). The header reads 诗渊 / 画匣 / 赴宴 and the page is one framed poem with a lone › under it; there is no footer. That *is* home (`#/` or empty hash). Do not open `admin.html`.

## Checks

- `#view-home` not `.hidden`; `a.frame` present with ≥ 2 `<p>`; last `<p>` has class `attr`.
- Click `a.frame` → hash `#/poem/<id>`, `#overlay` loses `.hidden`, `.pd-head h2` equals the title in `.attr`.
- `#dailyNext` click → `a.frame` href changes.
- 390 px: `document.documentElement.scrollWidth === 390`; `.frame.v4` width ≤ 310; `.frame.v8` renders horizontal (computed `writing-mode` `horizontal-tb`).
- Dark mode: toggle `#themeToggle` → `data-theme="dark"`, frame border stays visible (`--vermilion` dark value).

## Gotchas

- The poem rotates. Assert structure, not a title, unless you seeded `?home=<id>`.
- `file://` never fills the data; use the loopback server.
- `#langToggle` re-renders home; grab `#dailyMain` again after toggling.
- Single-character search finds almost nothing: the BM25 index holds bigrams only (plus one-character titles). This is by design of `tools/build_relevance.py`.
