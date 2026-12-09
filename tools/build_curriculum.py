#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Where each poem sits in the school curriculum.

    python3 tools/build_curriculum.py          # after build_site_data.py

Reads two hand-compiled lists in tools/curriculum/:

    moe.json        教育部课标附录「优秀诗文背诵推荐篇目」, 207 items. These are core (必背).
    textbooks.json  统编版语文教材 1–12 年级里印出的古诗文, 329 items, with grade, term, unit, slot.

Matches each entry to a corpus record by title + author, by 词牌 prefix
(textbook「渔歌子」 → corpus「渔歌子·西塞山前白鹭飞」), or by the first line
when the list gives one. Writes data/site/curriculum.json:

    rows  [[id, grade, term, core, order]]
          grade 1–12 (0 when only the stage is known), term 1=上 2=下 (0 unknown),
          core 1 when on the 教育部 recitation list, order = unit within the volume.
    stage [[id, stage]] for core pieces the textbooks do not place (stage 1 小学 2 初中 3 高中).

Pieces the corpus does not hold are listed on stdout, not in the output.
"""
import glob, json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SITE = os.path.join(ROOT, "data", "site")
SRC = os.path.join(HERE, "curriculum")

PUNCT = re.compile(r"[，。、；：？！,.;:?!「」『』“”‘’\s·]")
STAGE = {"小学": 1, "初中": 2, "高中": 3}
TERM = {"上": 1, "下": 2}

def norm_title(t):
    t = re.sub(r"[《》〈〉\s]", "", t or "")
    t = re.sub(r"[（(].*?[)）]", "", t)          # （节选）（其一）
    return t

ALIAS = {"陶潜": "陶渊明", "诗经·周南": "佚名", "诗经·秦风": "佚名", "诗经·邶风": "佚名", "诗经·郑风": "佚名", "诗经·卫风": "佚名", "汉乐府": "佚名", "北朝民歌": "佚名", "乐府诗集": "佚名", "诗经": "佚名", "楚辞": "屈原"}

def norm_author(a):
    a = re.sub(r"[《》\s]", "", a or "")
    a = re.sub(r"等$", "", a)
    return ALIAS.get(a, a)

def first_line(text):
    return PUNCT.sub("", (text or "").split("\n")[0])

def load_corpus():
    recs = []
    for f in sorted(glob.glob(os.path.join(SITE, "body", "*.json"))):
        recs += list(json.load(open(f, encoding="utf-8")).values())
    return recs

class Index:
    def __init__(self, recs):
        self.by_title, self.by_prefix, self.by_line = {}, {}, {}
        for r in recs:
            t = norm_title(r["title"])
            self.by_title.setdefault(t, []).append(r)
            for part in re.split(r"[·\s]", r["title"] or ""):   # 渔歌子·西塞山前 / 辋川集 鹿柴
                part = norm_title(part)
                if part and part != t: self.by_prefix.setdefault(part, []).append(r)
            fl = first_line(r["text"])
            if len(fl) >= 4:
                self.by_line.setdefault(fl[:6], []).append(r)

    def find(self, title, author, line):
        r = self.find1(title, title, author, line)
        if not r and "·" in title:                       # 破阵子·为陈同甫赋壮词以寄之 → 破阵子 + its first line
            stem = title.split("·")[0]
            r = self.find1(stem, stem, author, line or LINES.get(norm_title(stem) + "|" + norm_author(author), ""))
        return r

    def find1(self, title, _t, author, line):
        """One record or None. A given first line must agree; the author must
        agree unless the list leaves it anonymous (乐府, 民歌, 佚名)."""
        t, a = norm_title(title), norm_author(author)
        exact, cands = self.by_title.get(t, []), self.by_title.get(t, []) + self.by_prefix.get(t, [])
        l = PUNCT.sub("", line or "")
        if l:
            cands += [r for r in self.by_line.get(l[:6], []) if r not in cands]
            hit = [r for r in cands if first_line(r["text"]).startswith(l[:6])]
            cands = hit or exact                 # 黄鹤去/白云去: a variant first line still keeps an exact title
        loose = a in ("佚名", "") or a.endswith("乐府") or a.endswith("民歌")
        same = [r for r in cands if norm_author(r["author"]) == a or (loose and norm_author(r["author"]) in ("佚名", ""))]
        if len(same) == 1: return same[0]
        if len(same) > 1 and l: return same[0]          # same text under one author: duplicates
        ex = [r for r in same if norm_title(r["title"]) == t]
        if ex: return ex[0]                             # several copies of one exact title
        if not same and len(cands) == 1 and loose: return cands[0]
        return None

LINES = json.load(open(os.path.join(SRC, "lines.json"), encoding="utf-8"))

def noted_line(it):
    m = re.search(r"首句[：:]\s*(\S+)", it.get("note") or "")
    return m.group(1) if m else ""

def line_of(it):
    """The first line: the list's own note, else lines.json, else the 教育部 list's note for the same piece."""
    return noted_line(it) or LINES.get(norm_title(it["title"]) + "|" + norm_author(it["author"]), "")

def main():
    recs = load_corpus()
    ix = Index(recs)
    moe = json.load(open(os.path.join(SRC, "moe.json"), encoding="utf-8"))["items"]
    tb = json.load(open(os.path.join(SRC, "textbooks.json"), encoding="utf-8"))["items"]

    for it in moe:                                   # 首句 noted on the 教育部 list serve the textbook list too
        LINES.setdefault(norm_title(it["title"]) + "|" + norm_author(it["author"]), noted_line(it))

    core, core_stage, miss_core = {}, {}, []
    for it in moe:
        r = ix.find(it["title"], it["author"], line_of(it))
        if r:
            core[r["id"]] = 1
            core_stage.setdefault(r["id"], STAGE[it["stage"]])
        else:
            miss_core.append(it)

    placed, miss_tb = {}, []
    for it in tb:
        r = ix.find(it["title"], it["author"], line_of(it))
        if not r:
            miss_tb.append(it); continue
        key = (it["grade"], TERM.get(it["term"], 0), it.get("unit") or 0)
        if r["id"] not in placed or key < placed[r["id"]]:
            placed[r["id"]] = key                     # a piece printed twice sits where it first appears

    rows = [[pid, k[0], k[1], core.get(pid, 0), k[2]] for pid, k in placed.items()]
    rows.sort(key=lambda x: (x[1], x[2], -x[3], x[4]))
    stage = sorted([[pid, s] for pid, s in core_stage.items() if pid not in placed], key=lambda x: (x[1], x[0]))

    out = {"built": time.strftime("%Y-%m-%d"), "rows": rows, "stage": stage}
    path = os.path.join(SITE, "curriculum.json")
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

    print("curriculum.json: %d placed, %d core (%d by stage only), %d KB" %
          (len(rows), len(core), len(stage), os.path.getsize(path) // 1024))
    print("\n必背 missing from corpus (%d):" % len(miss_core))
    for it in miss_core: print("  %s %s %s" % (it["stage"], it["title"], it["author"]))
    print("\ntextbook pieces missing from corpus (%d):" % len(miss_tb))
    for it in miss_tb: print("  %s %s %s %s" % (it["volume"], it["slot"], it["title"], it["author"]))

if __name__ == "__main__":
    main()
