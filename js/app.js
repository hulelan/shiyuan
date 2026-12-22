/* 诗渊 — 应用逻辑
 *
 * 数据一律经 Store 按需取用（见 js/store.js）；本文件只管路由与呈现。
 * 每篇作品都有自己的地址 #/poem/<id>，可直接分享、可被收录。
 *
 * 界面文字一律过 T()（见 js/i18n.js）—— 只译界面，诗文与作者名不译。
 * 新加界面文案时记得包一层 T()，否则英文界面下会突然冒出一句中文。
 */
(function () {
  "use strict";

  // ---------- helpers ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function dyn(o) { return T.dyn(Store.dynastyName(o)); }
  function loading(host, msg) {
    host.innerHTML = '<p class="loading">' + (msg || T("取书中…")) + '</p>';
  }
  function failed(host, err) {
    host.innerHTML = '<p class="loadfail">' + T("没能取到这部分数据。") + '<br><small>' +
      esc(err && err.message || err) + '</small></p>';
  }
  // 视图切换过程中可能有慢请求回来，用序号作废过期的渲染
  var epoch = 0;
  function guard() { var mine = ++epoch; return function () { return mine === epoch; }; }

  /* ---------- 配画投稿 ----------
     开一个填好了作品信息的 GitHub issue。作品那几行是预填的（省得来回问
     "你说的是哪首"），画的信息留空等人填。收到之后走 tools/add_art.py 落地。
     issue 正文里那行 id 是关键：它就是 assets/art/index.json 里的 poem 字段。 */
  var REPO = "https://github.com/hulelan/shiyuan";

  // ---------- 卡片 ----------
  function poemCard(c) {
    var card = el("div", "card");
    card.innerHTML =
      '<span class="dyn">' + esc(dyn(c.d)) + ' · ' + esc(c.f) + '</span>' +
      '<h3>' + esc(c.t) + '</h3>' +
      '<span class="' + (c.a && c.a !== "佚名" ? "author author-link" : "author") + '">' + esc(c.a) + '</span>' +
      '<div class="excerpt">' + esc(c.x) + '</div>' +
      '<div class="tags">' + (c.th || []).map(function (t) {
        return '<span class="tag">' + esc(t) + '</span>';
      }).join("") + '</div>';
    card.addEventListener("click", function () { go("/poem/" + c.id); });
    var al = card.querySelector(".author-link");
    if (al) al.addEventListener("click", function (e) {
      e.stopPropagation(); go("/explore?a=" + encodeURIComponent(c.a));
    });
    return card;
  }

  function poemLines(p) { return (p.text || "").split("\n"); }
  function isProse(p) {
    var lines = poemLines(p);
    // 赋与文一样是散体：整段成篇，不是一行一句。
    // 站上原先没有赋，这个分支从没走过；不算进来的话，
    // 六百多字的《前赤壁赋》会按诗行那样居中、还带 3px 字距。
    return p.genre === "文" || p.genre === "赋" ||
      lines.some(function (l) { return l.length > 22; });
  }

  /* ---------- 首页 ----------
     每次打开随机抽一篇，按名气加权（data/site/home.json，tools/build_home.py）。
     抽过的记在 homeHist 里：右边的竖条换下一篇，左边的回上一篇，
     回到头了左边就不出现。刷新页面重抽。 */
  var homeHist = [], homeAt = -1, homePool = null, authorPy = {};
  function drawHome(pool) {
    var total = 0, i;
    for (i = 0; i < pool.length; i++) total += pool[i][1];
    var r = Math.random() * total;
    for (i = 0; i < pool.length; i++) { r -= pool[i][1]; if (r <= 0) break; }
    var id = pool[Math.min(i, pool.length - 1)][0];
    if (homeHist.indexOf(id) >= 0 && pool.length > homeHist.length) return drawHome(pool);
    return id;
  }
  function authorName(name) {
    return (T.isEn() && authorPy[name]) ? authorPy[name] : name;
  }
  function viewHome() {
    var host = $("#view-home"), ok = guard();
    loading(host);
    Promise.all([homePool ? Promise.resolve(homePool) : Store.home(), Store.art(), Store.authorPy()])
    .then(function (res) {
      if (!ok()) return;
      var art = res[1] || []; authorPy = res[2] || {};
      var artMap = {};
      art.forEach(function (a) { artMap[a.poem] = a; });
      // 配了画的那几篇抽中的机会放大一倍：画是特意配的，但首页还是以诗为主。
      // 只在第一次算：res[0] 已经是 homePool 时再乘，每点一次「下一首」权重就翻一番，
      // 几十次后首页只剩那五篇，上千次后权重溢出、drawHome 无限递归。
      if (!homePool) homePool = res[0].map(function (r) { return artMap[r[0]] ? [r[0], r[1] * 2] : r; });
      if (!homePool.length) return failed(host, new Error("首页候选为空"));
      if (homeAt < 0) {
        // ?home=<id> 指定首页先放哪一篇，核对版式用；平时随机抽
        var pick = /[?&]home=([0-9a-f]+)/.exec(location.search);
        homeHist.push(pick ? pick[1] : drawHome(homePool)); homeAt = 0;
      }
      return Store.poemById(homeHist[homeAt]).then(function (p) {
        if (!ok()) return;
        if (!p) return failed(host, new Error("找不到 " + homeHist[homeAt]));
        var pic = artMap[p.id];
        var lines = poemLines(p);
        var prose = isProse(p);
        /* 库里一行是一联（「北斗七星高，哥舒夜带刀。」），竖排要一句一列，
           所以先按逗号句号拆成句。竖排只给绝句律诗那样的短篇：八句以内、
           每句八字以内（七言加标点）。词和长诗按原行横排在同一个朱框里。
           窄屏上五到八句也横排（见 .frame.v8 的媒体查询）。
           --n 是最长一句的字数，竖排时框的高度由它算出来。 */
        var segs = [];
        lines.forEach(function (l) { (l.match(/[^，。；？！]+[，。；？！]*/g) || []).forEach(function (s) { segs.push(s); }); });
        var longest = segs.reduce(function (m, l) { return Math.max(m, l.length); }, 0);
        var vertical = !prose && segs.length <= 8 && longest <= 8;
        if (vertical) lines = segs;
        else longest = lines.reduce(function (m, l) { return Math.max(m, l.length); }, 0);
        var cls = "frame " + (prose ? "h prose" : vertical ? (segs.length <= 4 ? "v4" : "v8") : "h");
        var attrText = T.dyn(p.dynasty) + "　" + authorName(p.author) + "　" + p.title;
        var attr = esc(attrText);
        /* 落款那一列字小（18 对 52，字距 .3em 对 .12em），一个落款字约占 0.45 个诗字的高；
           篇名长的（「十一月四日风雨大作二首 其一」）得让框跟着长，不然落款折成两列。 */
        var n = Math.max(longest, Math.ceil(attrText.length * 0.45));
        var frame = '<a class="' + cls + '" id="dailyMain" href="#/poem/' + encodeURIComponent(p.id) +
          '" style="--n:' + n + '" aria-label="' + esc(p.title) + '：' + T("打开注、译、赏") + '">' +
          lines.map(function (l) {
            // 横排时长句得折，折在逗号句号后面，别折在词中间（配合 keep-all）
            return '<p>' + esc(l).replace(/([，。、；：？！])/g, "$1<wbr>") + '</p>';
          }).join("") +
          '<p class="attr">' + attr + '</p></a>';

        host.className = "view";
        host.innerHTML = '<div class="daily">' + frame + (pic ? artFigure(pic) : "") +
          '<button class="daily-next" id="dailyNext" aria-label="' + T("下一首") + '">›</button></div>';

        $("#dailyNext").addEventListener("click", function () {
          homeHist = homeHist.slice(0, homeAt + 1);
          homeHist.push(drawHome(homePool)); homeAt++;
          viewHome();
        });
      });
    })["catch"](function (e) { if (ok()) failed(host, e); });
  }

  /* 画的那一半版式。首页与「配画」视角共用，免得两处各写一遍、日后各改各的。 */
  function artFigure(pic) {
    var cap = [pic.dynasty, pic.artist].filter(Boolean).join(" ") +
      (pic.title ? '《' + pic.title + '》' : "");
    var credit = pic.credit
      ? (pic.link ? '<a href="' + esc(pic.link) + '" target="_blank" rel="noopener">' +
          esc(pic.credit) + '</a>' : esc(pic.credit))
      : "";
    return '<figure class="daily-art">' +
      '<img src="assets/art/' + esc(pic.file) + '" alt="' + esc(cap) + '" loading="lazy"' +
        (pic.w && pic.h ? ' width="' + pic.w + '" height="' + pic.h + '"' : "") + '>' +
      '<figcaption>' + esc(cap) + (credit ? '<span>' + credit + '</span>' : "") +
      '</figcaption></figure>';
  }

  var leafletPromise = null;

  /* Leaflet 按需加载：地图只是众多视角之一，首页不为它拖整份 CDN 资源
     （它原本还是 <head> 里唯一的第三方渲染阻塞依赖）。
     首次打开地图才注入 CSS + JS；加载失败 = 离线，走降级提示。 */
  function loadLeaflet() {
    if (typeof L !== "undefined") return Promise.resolve();
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise(function (resolve, reject) {
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(css);
      var s = document.createElement("script");
      s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
      s.onload = function () { resolve(); };
      s.onerror = function () {
        leafletPromise = null;      // 失败不留缓存：下次打开地图会重试（跟 store.js 同一套做法）
        reject(new Error("Leaflet 未能加载"));
      };
      document.head.appendChild(s);
    });
    return leafletPromise;
  }

  /* ---------- 探索 ----------
     诗文库、作者、体裁、时间轴、地图、配画，原先六页，现在一页。
     上面一条时间轴，按朝代拖一段；左边地图，右边一列；体裁、诗人、
     有画无画是几枚筛子。整张表（data/site/explore.json）取一次放在内存里，
     换筛子只是重画，不再取数。地址里带着筛子（#/explore?d=6-8&f=七绝&a=李白），
     所以一个筛好的列表可以直接分享。 */
  var EX = null, exBuilt = false, exMap = null, exLayer = null, exRows = [], exShown = 0;
  var exState = { d: null, y: null, f: null, a: null, p: null, art: false, k: null, b: false };
  var EX_PAGE = 90;
  // 上面那条带子一次只开一面：时（年尺）、体（体裁）、课（课本）。
  var exFacet = "d";
  var EX_STAGE = ["小学", "初中", "高中"], EX_GRADES = [[1, 6], [7, 9], [10, 12]];
  function exStageOf(g) { return g <= 6 ? 1 : g <= 9 ? 2 : 3; }

  function exParse(q) {
    var s = { d: null, y: null, f: null, a: null, p: null, art: false, k: null, b: false };
    (q || "").split("&").forEach(function (kv) {
      var i = kv.indexOf("="); if (i < 0) return;
      var k = kv.slice(0, i), v = decodeURIComponent(kv.slice(i + 1));
      if (k === "d") { var m = /^(-?\d+)(?:-(-?\d+))?$/.exec(v); if (m) s.d = [+m[1], +(m[2] || m[1])]; }
      else if (k === "y") { var my = /^(-?\d+)~(-?\d+)$/.exec(v); if (my) s.y = [+my[1], +my[2]]; }
      else if (k === "f") s.f = v;
      else if (k === "a") s.a = v;
      else if (k === "p") s.p = +v;
      else if (k === "art") s.art = v === "1";
      else if (k === "k") { if (/^(s[123]|g\d{1,2})$/.test(v)) s.k = v; }
      else if (k === "b") s.b = v === "1";
    });
    return s;
  }
  function exQuery(s) {
    var q = [];
    if (s.d) q.push("d=" + (s.d[0] === s.d[1] ? s.d[0] : s.d[0] + "-" + s.d[1]));
    if (s.y) q.push("y=" + s.y[0] + "~" + s.y[1]);
    if (s.f) q.push("f=" + encodeURIComponent(s.f));
    if (s.a) q.push("a=" + encodeURIComponent(s.a));
    if (s.p != null) q.push("p=" + s.p);
    if (s.art) q.push("art=1");
    if (s.k) q.push("k=" + s.k);
    if (s.b) q.push("b=1");
    return q.length ? "?" + q.join("&") : "";
  }
  function exSet(patch) {
    var s = {}; Object.keys(exState).forEach(function (k) { s[k] = exState[k]; });
    Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
    go("/explore" + exQuery(s));
  }
  function exDynName(o) {
    var d = EX.dyn.filter(function (x) { return x.o === o; })[0];
    return d ? T.dyn(d.k) : "";
  }
  function exMatch(r, skipPlace, skipTime) {
    var s = exState;
    if (!skipTime && s.d && (r[3] < s.d[0] || r[3] > s.d[1])) return false;
    if (!skipTime && s.y && (r[5] == null || r[5] < s.y[0] || r[5] > s.y[1])) return false;
    if (s.f && r[4] !== s.f) return false;
    if (s.a && r[2] !== s.a) return false;
    if (s.art && !EX.art[r[0]]) return false;
    var c = EX.cur[r[0]];
    if (s.b && !(c && c.c)) return false;
    if (s.k) {
      if (!c) return false;
      if (s.k[0] === "s" ? c.s !== +s.k[1] : c.g !== +s.k.slice(1)) return false;
    }
    if (!skipPlace && s.p != null && r[7] !== s.p) return false;
    return true;
  }

  function viewExplore(q) {
    var host = $("#view-explore"), ok = guard();
    exState = exParse(q);
    if (EX && exBuilt) return exPaint();
    if (!exBuilt) loading(host);
    Promise.all([EX ? Promise.resolve(EX) : Store.explore(), Store.art(), Store.authorPy(),
                 loadLeaflet()["catch"](function () { return null; }),
                 Store.curriculum()["catch"](function () { return null; })])
    .then(function (res) {
      if (!ok()) return;
      EX = res[0]; authorPy = res[2] || {};
      EX.art = {}; (res[1] || []).forEach(function (a) { EX.art[a.poem] = a; });
      EX.cur = exCurIndex(res[4]);
      exBuild(host);
      exPaint();
    })["catch"](function (e) { if (ok()) failed(host, e); });
  }

  /* 课本表：id → { s 学段 1–3, g 年级 1–12（只知学段则 0）, t 学期 1 上 2 下, c 必背, o 册内顺序 } */
  function exCurIndex(data) {
    var m = {};
    if (!data) return m;
    (data.rows || []).forEach(function (r) { m[r[0]] = { s: exStageOf(r[1]), g: r[1], t: r[2], c: r[3], o: r[4] }; });
    (data.stage || []).forEach(function (r) { if (!m[r[0]]) m[r[0]] = { s: r[1], g: 0, t: 0, c: 1, o: 999 }; });
    return m;
  }
  function exCurKey(c) { return c ? (c.g || EX_GRADES[c.s - 1][1] + 0.5) * 100 + c.t * 10 - c.c : 1e9; }
  function exGradeName(g) {
    if (T.isEn()) return "Grade " + g;
    return g <= 9 ? "一二三四五六七八九"[g - 1] + "年级" : "高" + "一二三"[g - 10];
  }
  function exCourseName(k) {
    if (!k) return "";
    return k[0] === "s" ? T(EX_STAGE[+k[1] - 1]) : exGradeName(+k.slice(1));
  }

  /* 骨架搭一次：带子、筛子、地图、列表。换语言时拆了重搭。 */
  function exBuild(host) {
    if (exMap) { exMap.remove(); exMap = null; exLayer = null; }
    host.innerHTML =
      '<div class="ex-facets" id="exFacets"></div>' +
      '<div class="ex-time" id="exTime"></div>' +
      '<div class="ex-forms" id="exForms" hidden></div>' +
      '<div class="ex-course" id="exCourse" hidden></div>' +
      '<div class="ex-chips" id="exChips"></div>' +
      '<div class="ex-body">' +
        '<div class="ex-map"><div id="exMapCanvas"></div></div>' +
        '<div class="ex-life" id="exLife" hidden></div>' +
        '<div class="ex-list">' +
          '<div class="ex-now" id="exNow"></div>' +
          '<div class="grid" id="exGrid"></div>' +
          '<div id="exMore"></div>' +
        '</div>' +
      '</div>';
    exBuildFacets();
    exBuildTime();
    window.addEventListener("resize", exDrawLife);
    exBuildForms();
    exBuildCourse();
    exBuildChips();
    if (typeof L !== "undefined") {
      exMap = L.map("exMapCanvas", { scrollWheelZoom: false, zoomControl: true }).setView([33.5, 112.5], 4);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        { maxZoom: 10, attribution: "© OpenStreetMap" }).addTo(exMap);
      exLayer = L.layerGroup().addTo(exMap);
      exMap.on("zoomend", exPaintMap);
    } else {
      $("#exMapCanvas").innerHTML = '<div class="map-fallback">' +
        T("地图组件需要联网加载（Leaflet / OpenStreetMap）。") + '</div>';
    }
    // 拖动列表时，上面那行说你现在在哪个朝代、哪个年代
    window.addEventListener("scroll", exNowLine, { passive: true });
    // 列表到底了就再铺一批
    var more = $("#exMore");
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        if (es.some(function (e) { return e.isIntersecting; })) exDrawMore();
      }, { rootMargin: "600px" }).observe(more);
    }
    exBuilt = true;
  }

  /* ---------- 时间轴 ----------
     一把匀尺，前1100到1912，一年一样宽。尺上是每十年的篇数，尺下是朝代，
     各按真实年份贴在自己的位置。尺上按下拖一段，列表就是那些年的诗；
     只点不拖，给五十年；点朝代，整个朝代。 */
  var EX_SPAN = { xianqin: [-1100, -221], weijin: [220, 420], tang: [618, 907], wudai: [907, 960],
                  song: [960, 1279], yuan: [1279, 1368], qing: [1644, 1912] };
  var EX_Y0 = -1100, EX_Y1 = 1912, EX_CLICK = 50;
  var exSegs = [], exDrag = null, exFacetTouched = false;
  function exBuildTime() {
    var box = $("#exTime"); box.innerHTML = '<canvas class="ex-ruler" id="exRuler"></canvas>' +
      '<div class="ex-dyn" id="exDyn"></div>';
    var row = $("#exDyn");
    exSegs = [];
    EX.dyn.forEach(function (d) {
      var sp = EX_SPAN[d.slug]; if (!sp) return;
      var s = el("div", "ex-seg", esc(T.dyn(d.k)));
      s.style.left = exPct(sp[0]) + "%"; s.style.width = (exPct(sp[1]) - exPct(sp[0])) + "%";
      s.addEventListener("click", function () {
        if (exState.d && exState.d[0] === d.o && exState.d[1] === d.o && !exState.y) exSet({ d: null });
        else exSet({ d: [d.o, d.o], y: null });
      });
      row.appendChild(s);
      exSegs.push({ el: s, y0: sp[0], y1: sp[1], o: d.o });
    });
    var ruler = $("#exRuler");
    ruler.addEventListener("pointerdown", function (e) {
      exDrag = { a: exYearAt(e.clientX) }; ruler.setPointerCapture(e.pointerId); e.preventDefault();
      exDrawRuler(exDragWin(e));
    });
    ruler.addEventListener("pointermove", function (e) { if (exDrag) exDrawRuler(exDragWin(e)); });
    function up(e) {
      if (!exDrag) return;
      var w = exDragWin(e); exDrag = null;
      exSet({ y: w, d: null });
    }
    ruler.addEventListener("pointerup", up);
    ruler.addEventListener("pointercancel", function () { exDrag = null; exPaintTime(); });
    window.addEventListener("resize", exPaintTime);
  }
  // a click is a fifty-year window; a drag is exactly what was dragged
  function exDragWin(e) {
    var a = exDrag.a, b = exYearAt(e.clientX);
    if (Math.abs(b - a) < 10) return exWinAt(a);
    return [Math.min(a, b), Math.max(a, b)];
  }
  function exWinAt(mid) {
    var a = Math.round(mid - EX_CLICK / 2), b = a + EX_CLICK;
    return [a, b];
  }
  function exPct(y) { return (y - EX_Y0) / (EX_Y1 - EX_Y0) * 100; }
  function exXOf(y, W) { return exPct(Math.max(EX_Y0, Math.min(EX_Y1, y))) / 100 * W; }
  function exYearAt(clientX) {
    var box = $("#exRuler").getBoundingClientRect(), x = clientX - box.left;
    var y = Math.round(EX_Y0 + (EX_Y1 - EX_Y0) * x / box.width);
    return Math.max(EX_Y0, Math.min(EX_Y1, y));
  }
  function exDrawRuler(win) {
    var cv = $("#exRuler"); if (!cv || !exSegs.length) return;
    var W = cv.clientWidth, H = 50, AX = 36, dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr;
    var c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    var css = getComputedStyle(document.documentElement);
    var ink = css.getPropertyValue("--grey-deep").trim() || "#5a5245", red = css.getPropertyValue("--vermilion").trim() || "#9c2c1c";
    var line = css.getPropertyValue("--hair").trim() || "#c9bfa8";
    // density per decade, only where the other filters let through
    var bins = {}, peak = 1;
    EX.poems.forEach(function (r) {
      if (r[5] == null || !exMatch(r, false, true)) return;
      var b = Math.floor(r[5] / 10) * 10; bins[b] = (bins[b] || 0) + 1; if (bins[b] > peak) peak = bins[b];
    });
    c.fillStyle = ink; c.globalAlpha = 0.55;
    Object.keys(bins).forEach(function (b) {
      var x0 = exXOf(+b, W), x1 = exXOf(+b + 10, W), h = Math.max(1, (AX - 4) * Math.sqrt(bins[b] / peak));
      c.fillRect(x0, AX - h, Math.max(1, x1 - x0 - 0.5), h);
    });
    c.globalAlpha = 1;
    // the axis: a tick every century, a year every 200 / 500 / 1000 depending on room
    c.fillStyle = line; c.fillRect(0, AX, W, 1);
    var px = W / (EX_Y1 - EX_Y0), step = [200, 500, 1000].filter(function (s) { return s * px >= 54; })[0] || 1000;
    c.fillStyle = ink; c.font = "10px " + (css.getPropertyValue("--ui").trim() || "serif"); c.textAlign = "center";
    for (var y = Math.ceil(EX_Y0 / 100) * 100; y <= EX_Y1; y += 100) {
      var x = exXOf(y, W), major = y % step === 0;
      c.fillRect(Math.round(x), AX, 1, major ? 6 : 3);
      if (major) { var lab = T.year(y), tw = c.measureText(lab).width / 2; c.fillText(lab, Math.max(tw, Math.min(W - tw, x)), H - 2); }
    }
    // the window
    if (win) {
      var a = exXOf(win[0], W), b = exXOf(win[1], W);
      c.fillStyle = red; c.globalAlpha = 0.16; c.fillRect(a, 0, Math.max(2, b - a), AX);
      c.globalAlpha = 1; c.fillRect(a, 0, 1, AX); c.fillRect(Math.max(a + 1, b - 1), 0, 1, AX);
    }
  }
  function exPaintTime() {
    exSegs.forEach(function (s) {
      s.el.classList.toggle("on", !!exState.d && s.o >= exState.d[0] && s.o <= exState.d[1]);
      s.el.classList.toggle("tight", s.el.clientWidth < s.el.scrollWidth - 2);
    });
    exDrawRuler(exState.y);
  }

  /* 三个字选带子：时、体、课。只是换一面，不改筛子。 */
  var EX_FACETS = [["d", "时", "exTime"], ["f", "体", "exForms"], ["k", "课", "exCourse"]];
  function exBuildFacets() {
    var box = $("#exFacets"); box.innerHTML = "";
    EX_FACETS.forEach(function (fc) {
      var b = el("button", "ex-facet", esc(T(fc[1])));
      b.setAttribute("data-facet", fc[0]);
      b.addEventListener("click", function () { exFacet = fc[0]; exPaintFacets(); exPaintChips(); if (fc[0] === "d") exPaintTime(); });
      box.appendChild(b);
    });
  }
  function exPaintFacets() {
    EX_FACETS.forEach(function (fc) {
      $("#" + fc[2]).hidden = exFacet !== fc[0];
    });
    document.querySelectorAll("#exFacets .ex-facet").forEach(function (b) {
      var k = b.getAttribute("data-facet");
      b.classList.toggle("on", k === exFacet);
      b.classList.toggle("has", k === "d" ? !!(exState.d || exState.y) : k === "f" ? !!exState.f : !!exState.k);
    });
  }

  /* 体：体裁一排，多的在前。 */
  function exBuildForms() {
    var box = $("#exForms"); box.innerHTML = "";
    var forms = {}; EX.poems.forEach(function (r) { if (r[4]) forms[r[4]] = (forms[r[4]] || 0) + 1; });
    var fl = Object.keys(forms).sort(function (a, b) { return forms[b] - forms[a]; });
    var all = el("button", "chip", esc(T("全部")));
    all.setAttribute("data-f", "");
    all.addEventListener("click", function () { exSet({ f: null }); });
    box.appendChild(all);
    fl.forEach(function (f) {
      var b = el("button", "chip", esc(f));
      b.setAttribute("data-f", f);
      b.addEventListener("click", function () { exSet({ f: exState.f === f ? null : f }); });
      box.appendChild(b);
    });
  }

  /* 课：上面三个学段，下面十二个年级，宽度按年级数分；点学段取整段，点年级取一年。
     每格里一个数，是本库里收了几篇。 */
  function exBuildCourse() {
    var box = $("#exCourse"); box.innerHTML = '<div class="ex-stages"></div><div class="ex-grades"></div>';
    var n = {}; Object.keys(EX.cur).forEach(function (id) { var c = EX.cur[id]; n["s" + c.s] = (n["s" + c.s] || 0) + 1; if (c.g) n["g" + c.g] = (n["g" + c.g] || 0) + 1; });
    var st = $(".ex-stages", box), gr = $(".ex-grades", box);
    EX_STAGE.forEach(function (name, i) {
      var k = "s" + (i + 1), b = el("button", "ex-seg ex-stage", esc(T(name)) + '<i>' + (n[k] || 0) + '</i>');
      b.style.flex = (EX_GRADES[i][1] - EX_GRADES[i][0] + 1);
      b.setAttribute("data-k", k);
      b.addEventListener("click", function () { exSet({ k: exState.k === k ? null : k }); });
      st.appendChild(b);
      for (var g = EX_GRADES[i][0]; g <= EX_GRADES[i][1]; g++) (function (g) {
        var kg = "g" + g, c = el("button", "ex-seg ex-grade", esc(T.isEn() ? String(g) : g <= 9 ? "一二三四五六七八九"[g - 1] : "高" + "一二三"[g - 10]) + '<i>' + (n[kg] || 0) + '</i>');
        c.setAttribute("data-k", kg); c.title = exGradeName(g);
        c.addEventListener("click", function () { exSet({ k: exState.k === kg ? null : kg }); });
        gr.appendChild(c);
      })(g);
    });
  }
  function exPaintCourse() {
    document.querySelectorAll("#exCourse .ex-seg").forEach(function (b) {
      var k = b.getAttribute("data-k"), on = exState.k === k ||
        (exState.k && exState.k[0] === "s" && k[0] === "g" && exStageOf(+k.slice(1)) === +exState.k[1]);
      b.classList.toggle("on", !!on);
    });
  }

  /* 筛子行：别的带子上选中的东西各留一枚可摘的标签；诗人一个输入框（带候选），
     必背一枚，配画一枚，地点选了才出现。 */
  function exBuildChips() {
    var box = $("#exChips"); box.innerHTML = "";
    var row2 = el("div", "ex-more");
    ["d", "f", "k"].forEach(function (k) {
      var t = el("button", "chip ex-tag"); t.setAttribute("data-tag", k);
      t.addEventListener("click", function () { exSet(k === "d" ? { d: null, y: null } : k === "f" ? { f: null } : { k: null }); });
      row2.appendChild(t);
    });
    var authors = {}; EX.poems.forEach(function (r) { if (r[2] && r[2] !== "佚名") authors[r[2]] = 1; });
    var wrap = el("span", "ex-poet");
    wrap.innerHTML = '<input list="exPoets" id="exPoet" autocomplete="off">' +
      '<datalist id="exPoets">' + Object.keys(authors).sort().map(function (a) {
        return '<option value="' + esc(a) + '">' + (T.isEn() && authorPy[a] ? esc(authorPy[a]) : "") + '</option>';
      }).join("") + '</datalist>';
    row2.appendChild(wrap);
    var poet = $("#exPoet", wrap);
    poet.addEventListener("change", function () {
      var v = this.value.trim();
      if (!v) return exSet({ a: null });
      if (authors[v]) exSet({ a: v });
    });
    var core = el("button", "chip ex-core", esc(T("必背")));
    core.addEventListener("click", function () { exSet({ b: !exState.b }); });
    row2.appendChild(core);
    var art = el("button", "chip ex-art", esc(T("配图")));
    art.addEventListener("click", function () { exSet({ art: !exState.art }); });
    row2.appendChild(art);
    var place = el("button", "chip ex-place");
    place.addEventListener("click", function () { exSet({ p: null }); });
    row2.appendChild(place);
    var clear = el("button", "chip ex-clear", "×");
    clear.title = T("清除筛选");
    clear.addEventListener("click", function () { go("/explore"); });
    row2.appendChild(clear);
    box.appendChild(row2);
  }
  function exTimeName() {
    var s = exState;
    if (s.y) return T.year(s.y[0]) + "–" + T.year(s.y[1]);
    if (!s.d) return "";
    return s.d[0] === s.d[1] ? exDynName(s.d[0]) : exDynName(s.d[0]) + "–" + exDynName(s.d[1]);
  }
  function exPaintChips() {
    document.querySelectorAll("#exForms .chip").forEach(function (b) {
      b.classList.toggle("active", (b.getAttribute("data-f") || null) === exState.f);
    });
    exPaintCourse();
    // a filter picked on a band that is now closed stays visible here, with its ×
    var names = { d: exTimeName(), f: exState.f || "", k: exCourseName(exState.k) };
    document.querySelectorAll("#exChips .ex-tag").forEach(function (t) {
      var k = t.getAttribute("data-tag"), show = names[k] && exFacet !== k;
      t.hidden = !show; if (show) t.textContent = names[k] + " ×";
    });
    var poet = $("#exPoet"); if (poet && document.activeElement !== poet) poet.value = exState.a || "";
    $("#exChips .ex-core").classList.toggle("active", exState.b);
    $("#exChips .ex-art").classList.toggle("active", exState.art);
    var pl = $("#exChips .ex-place"), p = exState.p != null && EX.places[exState.p];
    pl.hidden = !p;
    if (p) pl.textContent = p.n + " ×";
    $("#exChips .ex-clear").hidden = !(exState.d || exState.y || exState.f || exState.a || exState.p != null || exState.art || exState.k || exState.b);
  }

  /* 地图上的点是除地点外其余筛子筛过的，所以换地点不必先清掉地点。
     拉远了一千多个地名叠成一团，于是按缩放级别并格：一格里只有一地就是
     那一地，点它筛列表；一格里有好几地，点它放大过去。 */
  function exCell() {
    var z = exMap.getZoom();
    return z >= 8 ? 0 : z >= 6 ? 0.5 : z >= 5 ? 1 : 2;
  }
  function exPaintMap() {
    if (!exLayer) return;
    exLayer.clearLayers();
    var cell = exCell(), by = {};
    EX.poems.forEach(function (r) {
      if (r[7] < 0 || !exMatch(r, true)) return;
      var p = EX.places[r[7]];
      var k = cell ? Math.round(p.lat / cell) + "," + Math.round(p.lng / cell) : "p" + r[7];
      var g = by[k] || (by[k] = { n: 0, lat: 0, lng: 0, places: {} });
      g.n++; g.lat += p.lat; g.lng += p.lng; g.places[r[7]] = 1;
    });
    Object.keys(by).forEach(function (k) {
      var g = by[k], ids = Object.keys(g.places), one = ids.length === 1 ? +ids[0] : null;
      var on = one != null && exState.p === one;
      var size = g.n > 60 ? 32 : g.n > 15 ? 27 : 22;
      var icon = L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        html: '<div class="map-pin' + (on ? " on" : "") + (one == null ? " many" : "") +
          '" style="width:' + size + 'px;height:' + size + 'px">' + g.n + '</div>' });
      var title = one != null ? EX.places[one].n + (EX.places[one].m ? "（" + EX.places[one].m + "）" : "")
                              : T("{n} 处", { n: ids.length });
      var at = [g.lat / g.n, g.lng / g.n];
      L.marker(at, { icon: icon, title: title }).addTo(exLayer).on("click", function () {
        if (one != null) exSet({ p: on ? null : one });
        else exMap.setView(at, Math.min(exMap.getZoom() + 2, 10));
      });
    });
  }

  var exLife = null, exLifeAuthor = null, exLifeIndex = 0, exLifeRequest = 0, exLifePoints = [];
  function exLifeMapSize() {
    if (exMap) requestAnimationFrame(function () { exMap.invalidateSize(); });
  }
  function exPaintLife() {
    var name = exState.a, host = $("#exLife"), map = $(".ex-map");
    if (!name) {
      exLifeRequest++; exLife = null; exLifeAuthor = null; exLifePoints = [];
      host.hidden = true; map.hidden = false; exLifeMapSize();
      return;
    }
    if (exLifeAuthor === name) { exShowLife(); return; }
    exLifeAuthor = name; exLife = null; exLifeIndex = 0;
    host.hidden = true; map.hidden = false;
    var request = ++exLifeRequest;
    Store.authorLife(name).then(function (data) {
      if (request !== exLifeRequest || exLifeAuthor !== name || exState.a !== name) return;
      exLife = data; exShowLife();
    });
  }
  function exShowLife() {
    var host = $("#exLife"), map = $(".ex-map");
    if (!exLife || !exLife.rows || exLife.rows.length < 10) {
      host.hidden = true; map.hidden = false; exLifeMapSize();
      return;
    }
    map.hidden = true; host.hidden = false;
    if (host.getAttribute("data-author") !== exLifeAuthor) exBuildLife();
    exLifeIndex = Math.max(0, Math.min(exLife.rows.length - 1, exLifeIndex));
    exUpdateLife();
  }
  function exBuildLife() {
    var host = $("#exLife");
    host.innerHTML =
      '<div class="life-head"><span class="life-name"></span><span class="life-dates"></span></div>' +
      '<a class="life-current" href="#"><span class="life-when"></span><h3></h3><p></p></a>' +
      '<canvas class="life-ruler" tabindex="0" role="slider" aria-orientation="horizontal"></canvas>' +
      '<div class="life-ends"><span class="life-birth"></span><span class="life-death"></span></div>';
    host.setAttribute("data-author", exLifeAuthor);
    var name = authorName(exLifeAuthor), dates = T.year(exLife.b) + "–" + T.year(exLife.d);
    $(".life-name", host).textContent = name;
    $(".life-dates", host).textContent = dates;
    $(".life-birth", host).textContent = T.year(exLife.b);
    $(".life-death", host).textContent = T.year(exLife.d);
    var cv = $(".life-ruler", host);
    cv.setAttribute("aria-label", name + " · " + T("生平"));
    cv.setAttribute("aria-valuemin", "0");
    cv.setAttribute("aria-valuemax", String(exLife.rows.length - 1));
    var drag = null;
    function point(e) {
      var r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    cv.addEventListener("pointerdown", function (e) {
      var p = point(e), n = exLifeNearest(p.x, p.y);
      if (!n) return;
      drag = { x: p.x, y: p.y, moved: false, distance: n.d };
      cv.setPointerCapture(e.pointerId); exLifeSelect(n.i); e.preventDefault();
    });
    cv.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var p = point(e), n = exLifeNearest(p.x, p.y);
      if (Math.hypot(p.x - drag.x, p.y - drag.y) > 5) drag.moved = true;
      if (n) exLifeSelect(n.i);
    });
    cv.addEventListener("pointerup", function () {
      if (drag && !drag.moved && drag.distance < 20) go("/poem/" + exLife.rows[exLifeIndex][0]);
      drag = null;
    });
    cv.addEventListener("pointercancel", function () { drag = null; });
    cv.addEventListener("keydown", function (e) {
      var next = exLifeIndex;
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") next--;
      else if (e.key === "ArrowRight" || e.key === "ArrowUp") next++;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = exLife.rows.length - 1;
      else if (e.key === "Enter") { e.preventDefault(); go("/poem/" + exLife.rows[exLifeIndex][0]); return; }
      else return;
      e.preventDefault(); exLifeSelect(next);
    });
  }
  function exLifeNearest(x, y) {
    var best = null;
    exLifePoints.forEach(function (p, i) {
      var d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.d) best = { i: i, d: d };
    });
    return best;
  }
  function exLifeSelect(i) {
    exLifeIndex = Math.max(0, Math.min(exLife.rows.length - 1, i));
    exUpdateLife();
  }
  function exUpdateLife() {
    var host = $("#exLife"), cv = $(".life-ruler", host), r = exLife.rows[exLifeIndex];
    if (!r || !cv) return;
    var age = r[2] - exLife.b, when = T.year(r[2]) + " · " + T("{n} 岁", { n: age });
    $(".life-when", host).textContent = when;
    $(".life-current h3", host).textContent = r[1];
    $(".life-current p", host).textContent = r[4] || "";
    $(".life-current", host).href = "#/poem/" + r[0];
    $(".life-current", host).setAttribute("aria-label", T("打开 {title}", { title: r[1] }));
    cv.setAttribute("aria-valuenow", String(exLifeIndex));
    cv.setAttribute("aria-valuetext", r[1] + " · " + when);
    exDrawLife();
  }
  function exDrawLife() {
    var host = $("#exLife"), cv = host && $(".life-ruler", host);
    if (!cv || host.hidden || !exLife) return;
    var W = cv.clientWidth, H = cv.clientHeight || 140;
    if (!W) return;
    var dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr;
    var c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    var css = getComputedStyle(document.documentElement);
    var ink = css.getPropertyValue("--grey-deep").trim() || "#5a5245";
    var red = css.getPropertyValue("--vermilion").trim() || "#9c2c1c";
    var hair = css.getPropertyValue("--hair").trim() || "#c9bfa8";
    var paper = css.getPropertyValue("--paper").trim() || "#f5f1e6";
    var rows = exLife.rows, pad = 16, axis = H - 24, groups = {}, years = [];
    rows.forEach(function (r, i) {
      if (!groups[r[2]]) { groups[r[2]] = []; years.push(r[2]); }
      groups[r[2]].push(i);
    });
    exLifePoints = [];
    years.forEach(function (year) {
      var ids = groups[year], gap = Math.min(7, 72 / Math.max(1, ids.length - 1));
      ids.forEach(function (ix, j) {
        exLifePoints[ix] = {
          x: pad + (year - exLife.b) / Math.max(1, exLife.d - exLife.b) * (W - 2 * pad),
          y: axis - 10 - j * gap,
          n: ids.length
        };
      });
    });
    c.strokeStyle = hair; c.lineWidth = 1; c.beginPath();
    c.moveTo(pad, axis); c.lineTo(W - pad, axis); c.stroke();
    var selected = exLifePoints[exLifeIndex];
    if (selected) {
      c.save(); c.globalAlpha = .35; c.strokeStyle = red; c.beginPath();
      c.moveTo(selected.x, selected.y); c.lineTo(selected.x, axis); c.stroke(); c.restore();
    }
    rows.forEach(function (r, i) {
      var p = exLifePoints[i], on = i === exLifeIndex;
      var radius = on ? 4.5 : p.n > 36 ? 1.3 : p.n > 12 ? 1.8 : 2.5;
      c.beginPath(); c.arc(p.x, p.y, radius, 0, Math.PI * 2);
      if (r[3]) {
        c.fillStyle = paper; c.fill(); c.strokeStyle = on ? red : ink; c.lineWidth = on ? 1.6 : 1; c.stroke();
      } else {
        c.fillStyle = on ? red : ink; c.fill();
      }
    });
  }

  function exPaint() {
    if (exState.k && !exFacetTouched) exFacet = "k";
    exFacetTouched = true;
    exPaintFacets(); exPaintTime(); exPaintChips(); exPaintMap(); exPaintLife();
    exRows = EX.poems.filter(function (r) { return exMatch(r); });
    // 选了课本，列表就按年级、学期排，必背在前；否则仍按年代
    if (exState.k) exRows = exRows.slice().sort(function (a, b) {
      var ca = EX.cur[a[0]], cb = EX.cur[b[0]];
      return exCurKey(ca) - exCurKey(cb) || ca.o - cb.o || a[3] - b[3];
    });
    var grid = $("#exGrid"); grid.innerHTML = ""; exShown = 0;
    if (!exRows.length) grid.innerHTML = '<p class="empty">' + T("这里还没有作品。") + '</p>';
    exDrawMore();
    exNowLine();
  }
  function exCard(r) {
    var card = el("div", "card" + (EX.art[r[0]] ? " with-img" : ""));
    card.setAttribute("data-d", r[3]); if (r[5] != null) card.setAttribute("data-y", r[5]);
    var c = EX.cur[r[0]]; if (c) { card.setAttribute("data-g", c.g); card.setAttribute("data-t", c.t); card.setAttribute("data-s", c.s); }
    var yr = r[5] != null ? '<span class="yr">' + esc(T.year(r[5])) + '</span>' : "";
    var pic = EX.art[r[0]];
    card.innerHTML =
      (pic ? '<img class="card-img" src="assets/art/' + esc(pic.file) + '" alt="" loading="lazy">' : "") +
      '<span class="dyn">' + esc(exDynName(r[3])) + (r[4] ? ' · ' + esc(r[4]) : "") + yr + '</span>' +
      '<h3>' + esc(r[1]) + '</h3>' +
      '<span class="' + (r[2] && r[2] !== "佚名" ? "author author-link" : "author") + '">' + esc(authorName(r[2])) + '</span>' +
      (r[6] ? '<div class="excerpt">' + esc(r[6]) + '</div>' : "") +
      "";
    card.addEventListener("click", function () { go("/poem/" + r[0]); });
    var al = card.querySelector(".author-link");
    if (al) al.addEventListener("click", function (e) { e.stopPropagation(); exSet({ a: r[2] }); });
    return card;
  }
  function exDrawMore() {
    if (!exRows.length || exShown >= exRows.length) return;
    var grid = $("#exGrid"), end = Math.min(exShown + EX_PAGE, exRows.length);
    for (var i = exShown; i < end; i++) grid.appendChild(exCard(exRows[i]));
    exShown = end;
  }
  /* 列表顶上那一行：第一张还露着的卡片属于哪个朝代、哪个十年。 */
  function exNowLine() {
    var now = $("#exNow"); if (!now || !EX) return;
    var cards = $("#exGrid").children, top = now.getBoundingClientRect().bottom + 4;
    var lo = 0, hi = cards.length - 1, hit = null;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1, r = cards[mid].getBoundingClientRect();
      if (r.bottom < top) lo = mid + 1; else { hit = cards[mid]; hi = mid - 1; }
    }
    if (!hit || !hit.getAttribute) { now.textContent = ""; return; }
    if (exState.k) {                                  // 课本顺序时，顶上说年级学期
      var g = +hit.getAttribute("data-g"), t = +hit.getAttribute("data-t");
      now.textContent = g ? exGradeName(g) + (t ? (T.isEn() ? [" · 1st term", " · 2nd term"][t - 1] : "上下"[t - 1]) : "")
                          : T(EX_STAGE[+hit.getAttribute("data-s") - 1]);
      return;
    }
    var o = +hit.getAttribute("data-d"), y = hit.getAttribute("data-y");
    var dec = y != null ? Math.floor(+y / 10) * 10 : null;
    var when = dec == null ? "" : T.isEn() ? (dec >= 0 ? dec + "s" : T.year(dec)) : T.year(dec) + " 年代";
    now.textContent = exDynName(o) + (when ? "　" + when : "");
  }

  // ---------- 检索 ----------
  function viewSearch(q) {
    var host = $("#view-search"), ok = guard();
    loading(host, T("检索中…"));
    // 有 BM25 分片就用它（正文入索引、按相关性排序），没有就退回旧的那套
    var M = Store.manifest();
    var run = M && M.bm25Buckets ? Store.searchBM25(q) : Store.search(q);
    run.then(function (rows) {
      var ranked = M && M.bm25Buckets;
      if (!ok()) return;
      host.innerHTML = '<p class="view-intro">' +
        T('"<b>{q}</b>" 命中 <b>{n}</b> 条', { q: esc(q), n: rows.length }) + '</p>' +
        '<div id="searchBody"></div>';
      var body = $("#searchBody");
      if (!rows.length) {
        body.innerHTML = '<p class="empty">' +
          T(ranked ? "没有匹配的作品。" : "没有匹配的标题或作者。") + '</p>';
        return;
      }
      var list = el("div", "word-list");
      rows.slice(0, 300).forEach(function (r) {
        var row = el("div", "word-row",
          '<div class="wr-line">《' + esc(r.t) + '》</div>' +
          '<div class="wr-meta">' + esc(dyn(r.d)) + '·' + esc(r.a) + '</div>');
        row.addEventListener("click", function () { go("/poem/" + r.id); });
        list.appendChild(row);
      });
      body.appendChild(list);
      if (rows.length > 300) body.appendChild(el("p", "count", T("仅显示前 300 条")));
    })["catch"](function (e) { if (ok()) failed(host, e); });
  }

  /* ---------- 与此篇相近 ----------
     邻居是构建期算好的（tools/build_relevance.py）：字的二元组 TF-IDF
     加上句意的向量，两路合并。这里只负责把 id 换成看得懂的一行。

     邻居表里只有 id 和分数 —— 标题作者要现取。一次 Promise.all 抓齐，
     抓不到的那条就不显示，不让一条坏数据把整块拖垮。 */
  /* 只排名次，不印分数。
     排序用的是几套表的名次融合，展示分是余弦 —— 两者本来就不同调，
     并排放出来只会让人以为第三名比第一名更像。名次本身已经说完了要说的。 */
  function nearRow(card) {
    return '<a class="near-row" href="#/poem/' + esc(card.id) + '"><span class="nr-t">' + esc(card.title) +
      '</span><span class="nr-a">' + esc(authorName(card.author)) + ' · ' + esc(T.dyn(card.dynasty)) + '</span></a>';
  }
  function renderNear(p) {
    var host = $("#pdNear");
    if (!host) return;
    Store.near(p.id).then(function (rec) {
      if (!rec || !$("#pdNear")) return;
      host = $("#pdNear");
      var all = (rec.d || []).concat(rec.n || []);
      if (!all.length) return;
      return Promise.all(all.map(function (pair) {
        return Store.poemById(pair[0])["catch"](function () { return null; });
      })).then(function (poems) {
        var dn = (rec.d || []).length, kin = [], dup = [];
        poems.forEach(function (q, i) { if (q) (i < dn ? dup : kin).push(q); });
        if (!kin.length && !dup.length) return;
        var html = "";
        if (kin.length) html += '<h3 class="pd-h">' + T("与此篇相近") + '</h3>' + kin.map(nearRow).join("");
        if (dup.length) html += '<h3 class="pd-h dup">' + T("同篇异录") + '</h3>' + dup.map(nearRow).join("");
        host.innerHTML = html;
      });
    })["catch"](function () { /* 没有邻居不是错，静默即可 */ });
  }

  /* ---------- 行内笺注 ----------
     编辑层里的 notes 是 [{term, explain}]，term 多半是原文里一字不差的一段。
     从前它们只堆在「注　释」那一栏里 —— 读到"冯虚御风"想知道是什么意思，
     得先记住这四个字，再滚到下面去翻。莎剧的笺注本不是这么做的：
     难字就在字底下标一道线，看一眼就走。

     这里把 term 在正文里定位，包成可点的 span。规则三条：
       · 长的先匹配 —— 有"明月之诗"就不该只标出"明月"
       · 每条注只标第一次出现的地方 —— 通篇每个"之"都画线，等于没画
       · 已经标过的字不再重叠标注
     定不了位的（约 5%：并列词条、篇名之类）照旧留在下面那一栏，不丢。 */
  function buildGlossIndex(notes) {
    var list = (notes || []).filter(function (n) {
      return n && n.term && String(n.term).trim() && n.explain;
    }).map(function (n, i) {
      return { i: i, term: String(n.term).trim(), explain: String(n.explain) };
    });
    // 长的排前面：匹配时先来先得，长词才不会被短词抢走
    list.sort(function (a, b) { return b.term.length - a.term.length; });
    return list;
  }

  /* 一行原文 → 带注音、带笺注的 HTML。

     注音用 <ruby>，不再把一整行拼音堆在汉字上面那一块。
     从前是「一块拼音 + 一块汉字」，两块各自折行：绝句只有五七个字，
     两行刚好对得上；可《前赤壁赋》一段一百二十四字，两块一折，
     拼音与汉字就彻底错开 —— 上面十行罗马字，下面十行汉字，
     谁也不知道哪个音配哪个字。
     ruby 是浏览器专为这件事做的：注音焊在字上，怎么折行都跟着走。

     生成拼音时用的是 errors=lambda x: list(x)，所以标点也各占一个位置，
     拼音与汉字严格一一对应（已在全库核对）。标点头上不注音 —— 
     在「。」上面再印一个「。」没有意义。 */
  function annotate(line, pys, index, used) {
    var marks = [];
    index.forEach(function (g) {
      if (used[g.i]) return;
      var at = line.indexOf(g.term);
      if (at < 0) return;
      for (var k = 0; k < marks.length; k++) {
        if (at < marks[k].end && at + g.term.length > marks[k].start) return;
      }
      marks.push({ start: at, end: at + g.term.length, g: g });
      used[g.i] = true;
    });
    marks.sort(function (a, b) { return a.start - b.start; });

    function chars(from, to) {
      var out = "";
      for (var i = from; i < to; i++) {
        var ch = line[i], py = pys ? pys[i] : null;
        // 标点、空白、以及拼音与字面相同的（转不出音的字），都不注
        if (!py || py === ch || !/[一-鿿]/.test(ch)) { out += esc(ch); continue; }
        out += "<ruby>" + esc(ch) + "<rt>" + esc(py) + "</rt></ruby>";
      }
      return out;
    }

    if (!marks.length) return chars(0, line.length);
    var out = "", at = 0;
    marks.forEach(function (m) {
      // 按出现次序编号，注释栏照这个号排
      used[m.g.i] = used.n = (used.n || 0) + 1;
      out += chars(at, m.start);
      out += '<span class="gl" tabindex="0" role="button" data-g="' + m.g.i +
             '" aria-label="' + esc(m.g.term + "：" + m.g.explain) + '">' +
             chars(m.start, m.end) + '</span><sup class="gl-n">' + used[m.g.i] + '</sup>';
      at = m.end;
    });
    return out + chars(at, line.length);
  }

  /* 一个浮标，随点随移。不给每条注各做一个，是为了省 DOM ——
     《前赤壁赋》有四十三条注。 */
  /* 文档级的监听只挂一次。attachGloss 每开一篇就会调一次，
     每次都 addEventListener 的话，开过二十篇就有二十个监听在跑。 */
  var glossEsc = null, glossAway = null;

  function attachGloss(host, index) {
    var tip = el("div", "gl-tip");
    tip.hidden = true;
    host.appendChild(tip);
    var open = null;

    function hide() {
      tip.hidden = true;
      if (open) open.classList.remove("on");
      open = null;
    }
    function show(span) {
      var g = index.filter(function (x) { return x.i === +span.getAttribute("data-g"); })[0];
      if (!g) return;
      if (open === span) return hide();
      if (open) open.classList.remove("on");
      open = span;
      span.classList.add("on");
      tip.innerHTML = '<b>' + esc(g.term) + '</b>' + esc(g.explain);
      tip.hidden = false;

      // 贴着被点的词放：左右不越出浮层，上下不越出视窗。
      // 先放词下面；下面塞不下就翻到上面；两边都塞不下就往视窗里挤。
      var hb = host.getBoundingClientRect(), sb = span.getBoundingClientRect();
      tip.style.left = "0px";
      tip.style.top = "0px";
      var w = tip.offsetWidth, h = tip.offsetHeight, PAD = 10;

      var left = sb.left - hb.left + sb.width / 2 - w / 2;
      left = Math.max(PAD, Math.min(left, hb.width - w - PAD));
      tip.style.left = Math.round(left) + "px";

      var topVp = sb.bottom + 7;                       // 视窗坐标
      if (topVp + h + PAD > window.innerHeight) {
        topVp = sb.top - h - 7;                        // 翻到上面
      }
      topVp = Math.max(PAD, Math.min(topVp, window.innerHeight - h - PAD));
      tip.style.top = Math.round(topVp - hb.top) + "px";
    }

    host.querySelectorAll(".gl").forEach(function (sp) {
      sp.addEventListener("click", function (e) { e.stopPropagation(); show(sp); });
      sp.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(sp); }
      });
    });

    if (glossEsc) document.removeEventListener("keydown", glossEsc, true);
    if (glossAway) document.removeEventListener("click", glossAway, true);

    /* Esc 用捕获阶段，并且开着注的时候要拦下来。
       否则同一下 Esc 会先被浮层的关闭键接走 —— 想收起一条注，
       整首诗跟着关掉了。 */
    glossEsc = function (e) {
      if (e.key !== "Escape" || tip.hidden) return;
      e.stopPropagation();
      hide();
    };
    glossAway = function (e) {
      if (tip.hidden) return;
      if (!e.target.closest || (!e.target.closest(".gl") && !e.target.closest(".gl-tip"))) hide();
    };
    document.addEventListener("keydown", glossEsc, true);
    document.addEventListener("click", glossAway, true);
    return hide;
  }

  // ---------- 详情浮层 ----------
  /* 读诗的工具都摆在诗旁边：注释一栏常开，译文、英译、赏析三选一。
     没有的内容就不给按钮，也不留「待补充」。 */
  function readTabs(p) {
    var tabs = [];
    if (p.translation) tabs.push({ k: "yi", label: T("译文"), html: esc(p.translation) });
    if (p.english) tabs.push({ k: "en", label: "English", en: true,
      html: esc(p.english).replace(/\n/g, "<br>") +
        (p.englishBy ? '<div class="en-by">— ' + esc(p.englishBy) + '</div>' : "") });
    if (p.appreciation) tabs.push({ k: "shang", label: T("赏析"), html: esc(p.appreciation) });
    return tabs;
  }
  function metaLine(p) {
    var parts = [];
    parts.push(p.author && p.author !== "佚名"
      ? '<a href="#/explore?a=' + encodeURIComponent(p.author) + '">' + esc(authorName(p.author)) + '</a>'
      : '<span>' + esc(authorName(p.author)) + '</span>');
    parts.push('<span>' + esc(p.yearLabel ? p.yearLabel.replace(" ", " · ") : T.dyn(p.dynasty)) + '</span>');
    var form = p.form || p.formLabel;
    if (form) parts.push('<span>' + esc(form) + '</span>');
    if (p.place && p.place.name) parts.push('<span id="pdPlace">' + esc(p.place.name) +
      (p.place.modern ? '（' + esc(p.place.modern) + '）' : "") + '</span>');
    return parts.join("");
  }
  // 地点能在探索页上筛的，才做成链接
  function linkPlace(p) {
    if (!$("#pdPlace")) return;
    Store.explore().then(function (ex) {
      var sp = $("#pdPlace");
      var i = (ex.places || []).map(function (x) { return x.n; }).indexOf(p.place.name);
      if (i < 0 || !sp) return;
      var a = document.createElement("a");
      a.href = "#/explore?p=" + i;
      a.textContent = sp.textContent;
      sp.replaceWith(a);
    })["catch"](function () {});
  }
  function attachTabs(bar) {
    var btns = [].slice.call(bar.querySelectorAll('[role="tab"]'));
    function pick(b) {
      btns.forEach(function (x) {
        var on = x === b;
        x.setAttribute("aria-selected", String(on));
        x.tabIndex = on ? 0 : -1;
        document.getElementById(x.getAttribute("aria-controls")).hidden = !on;
      });
      b.focus();
    }
    btns.forEach(function (b, i) {
      b.addEventListener("click", function () { pick(b); });
      b.addEventListener("keydown", function (e) {
        var j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: btns.length - 1 }[e.key];
        if (j === undefined) return;
        e.preventDefault();
        pick(btns[(j + btns.length) % btns.length]);
      });
    });
  }
  function clauses(line) {
    var out = [], cur = "";
    for (var i = 0; i < line.length; i++) {
      cur += line[i];
      if ("，。、；：？！".indexOf(line[i]) >= 0) { out.push(cur); cur = ""; }
    }
    if (cur) out.push(cur);
    return out;
  }
  function openPoem(id) {
    var ov = $("#overlay"), d = $("#poemDetail");
    ov.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    var closeBtn = '<button class="pd-close" id="closeDetail" aria-label="' + T("关闭") + '">×</button>';
    d.innerHTML = '<div class="pd-tools">' + closeBtn + '</div><p class="loading">取书中…</p>';
    $("#closeDetail").addEventListener("click", closeDetail);

    Promise.all([Store.poemById(id), Store.art()]).then(function (res) {
      var p = res[0];
      if (!p) throw new Error(T("未找到 {id}", { id: id }));
      var pic = (res[1] || []).filter(function (a) { return a.poem === p.id; })[0];
      var lines = (p.text || "").split("\n");
      var pys = p.pinyin ? p.pinyin.split("\n") : [];
      var hasPy = pys.length === lines.length;
      // 散体默认收起拼音：整段注音铺在上面，篇幅翻倍。要看的人点一下就有。
      var prosePoem = p.genre === "文" || p.genre === "赋";
      var glossIdx = buildGlossIndex(p.notes), glossUsed = {};
      // 正文先排：annotate 一边排一边给用掉的注编号，注释栏靠这个号排序
      var bodyHtml = lines.map(function (ln, i) {
        var py = hasPy ? (pys[i] || "").split(" ") : null;
        // 拼音的个数得跟字数对上，对不上就整行不注 —— 错位的注音比没有还坏
        if (py && py.length !== ln.length) py = null;
        // 诗按标点分成几截，每截不在中间折行：手机上七言折成「四 + 三」而不是随处断
        var html = "", at = 0;
        (prosePoem ? [ln] : clauses(ln)).forEach(function (c) {
          html += '<span class="cl">' + annotate(c, py && py.slice(at, at + c.length), glossIdx, glossUsed) + '</span>';
          at += c.length;
        });
        return '<div class="pd-line"><span class="zh">' + html + '</span></div>';
      }).join("");

      // 注释栏：正文里标了号的按号排；在正文里找不到位置的跟在后面，不编号
      var numbered = glossIdx.filter(function (g) { return glossUsed[g.i]; })
        .sort(function (a, b) { return glossUsed[a.i] - glossUsed[b.i]; });
      var loose = glossIdx.filter(function (g) { return !glossUsed[g.i]; })
        .sort(function (a, b) { return a.i - b.i; });
      var noteLi = function (g) { return '<li><b>' + esc(g.term) + '</b>' + esc(g.explain) + '</li>'; };
      var notesHtml = (numbered.length || loose.length)
        ? '<aside class="pd-notes-col"><h3 class="pd-h">' + T("注释") + '</h3>' +
          (numbered.length ? '<ol class="pd-notes">' + numbered.map(noteLi).join("") + '</ol>' : "") +
          (loose.length ? '<ul class="pd-notes loose">' + loose.map(noteLi).join("") + '</ul>' : "") +
          '</aside>'
        : "";

      var tabs = readTabs(p);
      var cur = (T.isEn() && p.english) ? "en" : (tabs[0] || {}).k;
      var readHtml = tabs.length
        ? '<div class="pd-read"><div class="pd-tabs" role="tablist">' +
          tabs.map(function (t) {
            return '<button role="tab" id="pdTab-' + t.k + '" aria-controls="pdPanel-' + t.k +
              '" aria-selected="' + (t.k === cur) + '" tabindex="' + (t.k === cur ? 0 : -1) + '">' +
              t.label + '</button>';
          }).join("") + '</div>' +
          tabs.map(function (t) {
            return '<div class="pd-panel' + (t.en ? " en" : "") + '" role="tabpanel" id="pdPanel-' + t.k +
              '" aria-labelledby="pdTab-' + t.k + '"' + (t.k === cur ? "" : " hidden") + '>' + t.html + '</div>';
          }).join("") + '</div>'
        : "";
      var aiHtml = p.enrichedBy
        ? '<p class="ai-note">' + T("译文、注释、赏析由 {by} 生成，请自行斟酌", { by: esc(p.enrichedBy) }) + '</p>'
        : "";

      d.innerHTML =
        '<header class="pd-head"><div class="pd-title"><h2>' + esc(p.title) + '</h2>' +
          '<p class="pd-meta">' + metaLine(p) + '</p></div>' +
          '<div class="pd-tools">' +
            (hasPy ? '<button class="pd-py" id="pyToggle" aria-pressed="false">' + T("拼音") + '</button>' : "") +
            closeBtn + '</div></header>' +
        '<div class="pd-body"><div class="pd-main">' +
          '<div class="pd-poem no-pinyin' + (prosePoem ? " prose" : "") + '" id="pdPoem">' + bodyHtml + '</div>' +
          readHtml + aiHtml + '</div>' + notesHtml + '</div>' +
        '<footer class="pd-foot"><div class="pd-near" id="pdNear"></div>' +
          (pic ? '<div class="pd-art"><h3 class="pd-h">' + T("配一幅画") + '</h3>' + artFigure(pic) +
            (pic.ccp ? '<a class="pd-ccp" href="https://classicalchinesepainting.com/?p=' + esc(pic.ccp) + '">' +
              T("在画匣中展卷") + ' →</a>' : "") + '</div>' : "") +
        '</footer>';

      $("#closeDetail").addEventListener("click", closeDetail);
      if (hasPy) $("#pyToggle").addEventListener("click", function () {
        var hidden = $("#pdPoem").classList.toggle("no-pinyin");
        this.setAttribute("aria-pressed", String(!hidden));
      });
      if (tabs.length) attachTabs($(".pd-tabs", d));
      if (glossIdx.length) attachGloss(d, glossIdx);
      linkPlace(p);
      renderNear(p);
    })["catch"](function (e) {
      d.innerHTML = '<div class="pd-tools">' + closeBtn + '</div>' +
        '<p class="loadfail">' + T("没能取到这首作品。") + '<br><small>' + esc(e.message) + '</small></p>';
      $("#closeDetail").addEventListener("click", closeDetail);
    });
  }
  // 浮层是叠在某个视图之上的：关掉就退回上一条地址
  var underlying = "/";
  function closeDetail() {
    $("#overlay").classList.add("hidden");
    document.body.style.overflow = "";
    if (location.hash.indexOf("#/poem/") === 0) go(underlying, true);
  }

  // ---------- 路由 ----------
  var VIEWS = ["home", "explore", "search"];
  function show(v) {
    VIEWS.forEach(function (n) { $("#view-" + n).classList.toggle("hidden", n !== v); });
    document.querySelectorAll("#viewTabs > button[data-view]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-view") === v);
    });
  }
  function go(path, replace) {
    if (replace) location.replace("#" + path); else location.hash = path;
  }

  function route() {
    var raw = location.hash.replace(/^#/, "") || "/";
    var parts = raw.split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
    var head = parts[0] || "home";

    if (head === "poem") {
      openPoem(parts[1]);
      return;
    }
    // 记住浮层底下是哪一页，关闭时好退回去
    underlying = raw;
    if (!$("#overlay").classList.contains("hidden")) {
      $("#overlay").classList.add("hidden");
      document.body.style.overflow = "";
    }
    window.scrollTo(0, 0);

    // 旧地址各归其位：都是探索页上的某个筛法
    var dynOf = function (slug) {
      var d = (Store.manifest().dynasties || []).filter(function (x) { return x.slug === slug; })[0];
      return d ? "?d=" + d.o : "";
    };
    switch (head) {
      case "explore":  show("explore");  return viewExplore((raw.split("?")[1] || ""));
      case "library":  return go("/explore" + (parts[1] ? dynOf(parts[1].split("?")[0]) : ""), true);
      case "author":   return go("/explore?a=" + encodeURIComponent(parts[1] || ""), true);
      case "type":     return go("/explore" + (parts[1] ? "?f=" + encodeURIComponent(parts[1]) : ""), true);
      case "art":      return go("/explore?art=1", true);
      case "authors": case "theme": case "word": case "timeline": case "map":
                       return go("/explore", true);
      case "search":   show("search");   return viewSearch(parts.slice(1).join("/"));
      default:         show("home");     return viewHome();
    }
  }

  var TAB_LABEL = { explore: "探索" };

  // ---------- 中 / EN ----------
  /* 只换界面。诗文、作者名、体裁名、主题词都不动 —— 那些是内容。
     切换后重走一遍 route()：所有视图都是现渲染的，不必刷新页面。 */
  function applyChrome() {
    document.querySelectorAll("#viewTabs button[data-view]").forEach(function (b) {
      var k = b.getAttribute("data-view");
      if (TAB_LABEL[k]) b.textContent = T(TAB_LABEL[k]);
    });
    var sb = $("#search");
    if (sb) sb.setAttribute("aria-label", T("搜索"));
    var lt = $("#langToggle");
    if (lt) {
      lt.textContent = T.isEn() ? "中文" : "EN";
      lt.setAttribute("title", T.isEn() ? "切换为中文" : "Read the interface in English");
    }
  }

  // ---------- init ----------
  function init() {
    document.querySelectorAll("#viewTabs > button[data-view]").forEach(function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-view");
        go(v === "home" ? "/" : "/" + v);
      });
    });

    var lt = $("#langToggle");
    if (lt) lt.addEventListener("click", function () {
      T.set(T.isEn() ? "zh" : "en");
      exBuilt = false;              // 探索页是一次性搭起来的，换语言要重搭
      applyChrome();
      paintTheme();
      route();
    });

    // 明暗：没选过就跟系统；点一下就定下来，压过系统，再点换回去
    var tt = $("#themeToggle");
    function isDark() {
      var th = document.documentElement.getAttribute("data-theme");
      if (th) return th === "dark";
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    function paintTheme() {
      if (!tt) return;
      var tip = isDark() ? T("日间") : T("夜读");
      tt.setAttribute("title", tip); tt.setAttribute("aria-label", tip);
    }
    if (tt) tt.addEventListener("click", function () {
      var next = isDark() ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("theme", next); } catch (e) {}
      paintTheme();
      exPaintTime(); exDrawLife();
    });
    if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      paintTheme(); exPaintTime(); exDrawLife();
    });
    paintTheme();

    var box = $("#search"), timer = null;
    box.addEventListener("input", function () {
      var v = this.value.trim();
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (v) go("/search/" + encodeURIComponent(v));
      }, 260);
    });

    $("#overlay").addEventListener("click", function (e) { if (e.target === this) closeDetail(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDetail(); });
    window.addEventListener("hashchange", route);

    applyChrome();
    Store.boot().then(function (m) {
      applyChrome();
      route();
    })["catch"](function (e) {
      $("#main").innerHTML = '<p class="loadfail">' + T("数据没能载入。") + '<br><small>' +
        esc(e.message) + '</small><br><small>若是本地打开的文件，请改用 http 方式访问' +
        '（在项目目录执行 python3 -m http.server）。</small></p>';
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
