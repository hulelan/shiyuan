# Explore · 课 (curriculum face)

The explore page's top band has three faces chosen by `#exFacets .ex-facet[data-facet]`: `d` 时 (year ruler + dynasties, `#exTime`), `f` 体 (form chips, `#exForms`), `k` 课 (school, `#exCourse`). Only one face is visible; a face that holds a filter while closed gets `.has` (a red dot) and its filter appears as a removable tag `#exChips .ex-tag` in the chips row. Data: `data/site/curriculum.json` from `tools/build_curriculum.py`.

## Sub-features

- `facets` — clicking a facet only swaps the visible band; the hash does not change.
- `course-band` — `#exCourse .ex-stages .ex-seg[data-k=s1|s2|s3]` and `.ex-grades .ex-seg[data-k=g1…g12]`, each with an `<i>` count; click sets `k=` in the hash (`#/explore?k=g3`), click again clears it. A stage lights its grades.
- `course-order` — with `k` set the grid is sorted by grade, term, core first, unit; `#exNow` reads `三年级上` (or `小学` for pieces placed only by stage). Cards carry `data-g`, `data-t`, `data-s`.
- `core-chip` — `#exChips .ex-core` toggles `b=1`; narrows to 教育部 recitation pieces in any face; order stays chronological unless `k` is set.
- `tags` — `.ex-tag[data-tag=d|f|k]` shows the closed faces' active filters with ×; click clears that filter.
- `ruler-density` — the year ruler's bins respect `k` and `b` as well as form, poet and painting.

## How to get to it (user POV)

Open 探索, click 课. Click 三 in the grade row: the list becomes 三年级上 then 三年级下; the sticky line above the grid says so. Click 时: the ruler returns, and a 三年级 × tag sits in the chips row. Click 必背 to keep only recitation pieces. `#/explore?k=g3&b=1` is shareable.

## Checks

- `#/explore?k=g8`: `#exNow` is `八年级上`; first cards are core (黄鹤楼, 使至塞上…), non-core follow within the same term.
- `#/explore?k=s1` at 390px: twelve grade cells fit on one row (counts hidden by CSS).
- Switching language rebuilds the band: facets read Era / Form / School, grades read 1…12, stages Primary / Middle / High.
