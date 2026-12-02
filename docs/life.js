/* 55세 생애설계과정: 6영역 점검 체크와 목표·계획 메모를 이 브라우저(localStorage)에만 저장합니다. 서버로 보내지 않습니다. */
(function (global) {
  "use strict";
  var KEY = "life_design_v1";
  var AREAS = ["work", "health", "finance", "family", "relation", "leisure"];
  var NAMES = { work: "일", health: "건강", finance: "재무", family: "가족", relation: "관계", leisure: "여가" };

  function load() {
    try {
      var o = JSON.parse(global.localStorage.getItem(KEY) || "{}");
      return o && typeof o === "object" ? o : {};
    } catch (_) { return {}; }
  }
  function save(data) {
    try { global.localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (_) { return false; }
  }
  function area(data, id) {
    var a = data[id];
    if (!a || typeof a !== "object") a = data[id] = {};
    if (!Array.isArray(a.checks)) a.checks = [];
    if (!a.plan || typeof a.plan !== "object") a.plan = {};
    return a;
  }
  /** 체크된 항목 수 (배열 길이를 total로 제한) */
  function score(checks, total) {
    var n = 0;
    for (var i = 0; i < (total || checks.length); i++) if (checks[i] === true) n++;
    return n;
  }
  function level(ratio) { return ratio >= 0.75 ? "잘 준비됨" : ratio >= 0.5 ? "보완하면 좋음" : ratio > 0 ? "준비가 더 필요함" : "미점검"; }

  global.LifeDesign = { score: score, level: level, load: load, KEY: KEY, AREAS: AREAS };

  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // ---- 영역 페이지 ----
  var box = document.querySelector(".life-checks[data-life-area]");
  if (box) {
    var id = box.getAttribute("data-life-area");
    var inputs = Array.prototype.slice.call(box.querySelectorAll("input[data-life-check]"));
    var data = load(), a = area(data, id);
    inputs.forEach(function (inp, i) { inp.checked = a.checks[i] === true; });
    var plans = Array.prototype.slice.call(document.querySelectorAll("textarea[data-life-plan]"));
    plans.forEach(function (t) { t.value = typeof a.plan[t.getAttribute("data-life-plan")] === "string" ? a.plan[t.getAttribute("data-life-plan")] : ""; });
    var saved = $("lifeSaved");
    var flash = function (ok) { if (saved) saved.textContent = ok ? "저장됨 (이 브라우저에만 보관)" : "저장할 수 없습니다(브라우저 저장소가 막혀 있음). 내용은 이 화면에서만 유지됩니다."; };
    var paint = function () {
      var n = score(inputs.map(function (x) { return x.checked; }), inputs.length);
      $("lifeScore").textContent = n + " / " + inputs.length;
      $("lifeScoreText").textContent = level(n / inputs.length);
      $("lifeBar").style.width = (n / inputs.length * 100) + "%";
    };
    var persist = function () {
      var d = load(), x = area(d, id);
      x.checks = inputs.map(function (i) { return i.checked; });
      plans.forEach(function (t) { x.plan[t.getAttribute("data-life-plan")] = t.value; });
      flash(save(d));
    };
    inputs.forEach(function (i) { i.addEventListener("change", function () { paint(); persist(); }); });
    var timer = null;
    plans.forEach(function (t) { t.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(persist, 400); }); });
    paint();
  }

  // 옛 주소 호환: 예전에는 index.html이 시뮬레이터였습니다. 시뮬레이터용 딥링크(?case= ?preset= ?wizard= #s= #패널)로 열리면 simulator.html로 보냅니다.
  var hubPage = document.querySelectorAll("[data-life-card]").length > 0;
  if (hubPage && typeof location !== "undefined" && (/[?&](case|preset|wizard)=/.test(location.search) || location.hash.length > 1)) {
    location.replace("simulator.html" + location.search + location.hash);
    return;
  }

  // ---- 과정 소개(허브) ----
  var cards = document.querySelectorAll("[data-life-card]");
  if (cards.length) {
    var render = function () {
      var d = load(), sum = 0, total = 0;
      Array.prototype.forEach.call(cards, function (c) {
        var id = c.getAttribute("data-life-card"), t = Number(c.getAttribute("data-total")) || 1;
        var n = score(area(d, id).checks, t);
        sum += n; total += t;
        c.querySelector(".life-mini i").style.width = (n / t * 100) + "%";
        c.querySelector(".life-count").textContent = n === 0 && !area(d, id).checks.length ? "미점검" : n + " / " + t + " · " + level(n / t);
      });
      $("lifeTotal").textContent = sum ? "전체 준비도 " + sum + " / " + total + " (" + Math.round(sum / total * 100) + "%)" : "아직 점검한 영역이 없습니다. 영역을 눌러 시작하세요.";
    };
    render();
    $("lifeReset").addEventListener("click", function () {
      if (!global.confirm("이 브라우저에 저장된 6영역 점검 결과와 계획을 모두 지울까요?")) return;
      try { global.localStorage.removeItem(KEY); } catch (_) {}
      render();
    });
    $("lifePrint").addEventListener("click", function () {
      var d = load(), out = $("lifePrintArea");
      out.textContent = "";
      out.appendChild(el("h2", null, "55세 생애설계 — 나의 점검·계획 요약"));
      Array.prototype.forEach.call(cards, function (c) {
        var id = c.getAttribute("data-life-card"), t = Number(c.getAttribute("data-total")) || 1, x = area(d, id);
        var n = score(x.checks, t);
        out.appendChild(el("h3", null, NAMES[id] + " — " + n + " / " + t));
        [["now", "지금~1년"], ["mid", "정년 전 중간 목표"], ["end", "정년 전 이루고 싶은 모습"]].forEach(function (p) {
          out.appendChild(el("p", null, p[1] + ": " + (x.plan[p[0]] || "(미작성)")));
        });
      });
      out.hidden = false;
      document.body.classList.add("life-printing");
      global.print();
      document.body.classList.remove("life-printing");
      out.hidden = true;
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
