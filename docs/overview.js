/* 한눈에 보기 — 연도별 기준값 그래프와 기준 연도별(올해·내년) 실수령액 비교.
 * 그래프 값은 모두 taxrates.js에서 읽습니다. 값을 고치면 그래프도 함께 바뀝니다.
 * 발표 전이라 가정한 값(taxrates.js의 assumed)은 점선과 빈 점으로 그립니다.
 * 외부 라이브러리 없이 SVG로 그려 오프라인(file://)에서도 동작합니다. */
(function (global) {
  "use strict";

  /** 연도별 그래프 정의: 값 읽는 함수와 단위 */
  function seriesDefs(TR) {
    var ys = TR.list().slice().sort(function (a, b) { return a - b; });
    var yv = function (k, scale) { return ys.map(function (y) { return { year: y, v: TR.years[y][k] * (scale || 1), est: TR.isAssumed(y, k) }; }); };
    var ub = function (k) { return ys.map(function (y) { var u = TR.unemployment(y); return { year: y, v: Math.round(u[k] * 1e6), est: u.year !== y || TR.isAssumed(y, k === "upper" ? "ubUpper" : "ubLower") }; }); };
    return [
      { id: "ltci", title: "장기요양보험료율", unit: "건보료 대비 %", fmt: pct, series: [{ name: "장기요양", points: yv("ltciRateOfNhis") }] },
      { id: "np", title: "국민연금 근로자 부담률", unit: "%", fmt: pct, series: [{ name: "근로자 부담", points: yv("npEmployeeRate") }] },
      { id: "nhisRate", title: "건강보험료율", unit: "%", fmt: pct, series: [{ name: "건보료율", points: yv("nhisRate") }] },
      { id: "nhisMin", title: "건보 월 최저보험료", unit: "원", fmt: won, series: [{ name: "최저보험료", points: yv("nhisMinMonthly") }] },
      { id: "nhisCap", title: "직장 보수월액보험료 상한", unit: "만원/월", fmt: man, series: [{ name: "상한", points: yv("nhisCapMonthly", 1e-4) }] },
      { id: "ub", title: "실업급여 1일 하한·상한", unit: "원", fmt: won, series: [{ name: "하한", points: ub("lower") }, { name: "상한", points: ub("upper"), alt: true }] },
    ];
  }
  function pct(v) { return (Math.round(v * 100) / 100) + "%"; }
  function won(v) { return Math.round(v).toLocaleString("ko-KR") + "원"; }
  function man(v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR") + "만원"; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  /** 꺾은선 SVG. 가정한 점으로 들어가는 구간은 점선, 그 점은 빈 원. */
  function lineChart(def) {
    var W = 320, H = 170, L = 58, R = 14, T = 14, B = 26;
    var all = [];
    def.series.forEach(function (s) { s.points.forEach(function (p) { all.push(p.v); }); });
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.05 || 1;
    lo -= pad; hi += pad;
    var n = def.series[0].points.length;
    var x = function (i) { return L + (n === 1 ? 0 : i * (W - L - R) / (n - 1)); };
    var y = function (v) { return T + (hi - v) * (H - T - B) / (hi - lo); };
    var g = "";
    for (var k = 0; k <= 2; k++) {
      var v = lo + pad + (hi - lo - 2 * pad) * k / 2, yy = y(v);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" class="ov-grid"/>';
      g += '<text x="' + (L - 6) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" class="ov-tick">' + esc(def.fmt(v)) + "</text>";
    }
    def.series[0].points.forEach(function (p, i) { g += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="ov-tick">' + p.year + "</text>"; });
    def.series.forEach(function (s) {
      var cls = s.alt ? "ov-line ov-alt" : "ov-line";
      for (var i = 1; i < s.points.length; i++) {
        var a = s.points[i - 1], b = s.points[i];
        g += '<line x1="' + x(i - 1).toFixed(1) + '" y1="' + y(a.v).toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y2="' + y(b.v).toFixed(1) + '" class="' + cls + (b.est ? " ov-est" : "") + '"/>';
      }
      s.points.forEach(function (p, i) {
        g += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.v).toFixed(1) + '" r="4" class="' + (s.alt ? "ov-dot ov-alt" : "ov-dot") + (p.est ? " ov-est" : "") + '"><title>' + esc(s.name + " " + p.year + ": " + def.fmt(p.v) + (p.est ? " (가정)" : "")) + "</title></circle>";
      });
    });
    var label = def.title + ": " + def.series.map(function (s) { return s.name + " " + s.points.map(function (p) { return p.year + " " + def.fmt(p.v) + (p.est ? "(가정)" : ""); }).join(", "); }).join(" / ");
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">' + g + "</svg>";
  }

  /**
   * 같은 플랜을 두 기준 연도 요율로 계산해 비교합니다(전 기간에 그 해 요율을 적용).
   * @returns {{from:number,to:number,rows:Array<{age,year,netA,netB,diff}>, firstDiff:number, avgDiff:number, totalDiff:number, unit:string}}
   *   금액은 월 만원(netA/netB/diff), totalDiff는 기간 합계 만원
   */
  function compareRateYears(E, state, from, to) {
    var run = function (y) {
      var st = JSON.parse(JSON.stringify(state));
      E.migrateTaxConfig(st.taxConfig);
      E.applyRateYear(st.taxConfig, y);
      return E.runSimulation(st).yearlyRecords;
    };
    var a = run(from), b = run(to);
    var rows = a.map(function (r, i) {
      var nb = b[i] ? b[i].netCif : r.netCif;
      return { age: r.age, year: r.year, netA: r.netCif * 100, netB: nb * 100, diff: (nb - r.netCif) * 100, costA: r.totalCost * 100, costB: (b[i] ? b[i].totalCost : r.totalCost) * 100 };
    });
    var total = rows.reduce(function (s, r) { return s + r.diff * 12; }, 0);
    return {
      from: from, to: to, rows: rows,
      firstDiff: rows.length ? rows[0].diff : 0,
      avgDiff: rows.length ? total / 12 / rows.length : 0,
      totalDiff: total,
      unit: state.meta && state.meta.valueMode === "real" ? "현재가치" : "명목",
    };
  }

  /** 나이별 월 실수령액 차이 막대 SVG(음수 = 줄어듦) */
  function diffBars(cmp) {
    var W = 680, H = 190, L = 56, R = 10, T = 12, B = 26;
    var rows = cmp.rows;
    var max = Math.max(0.5, Math.max.apply(null, rows.map(function (r) { return Math.abs(r.diff); })));
    var mid = T + (H - T - B) / 2, sc = (H - T - B) / 2 / max;
    var bw = Math.max(2, (W - L - R) / Math.max(1, rows.length) - 2);
    var g = '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + mid + '" y2="' + mid + '" class="ov-base"/>';
    [max, -max].forEach(function (v) { g += '<text x="' + (L - 6) + '" y="' + (mid - v * sc + 4).toFixed(1) + '" text-anchor="end" class="ov-tick">' + (v > 0 ? "+" : "") + (Math.round(v * 10) / 10) + "만</text>"; });
    rows.forEach(function (r, i) {
      var x = L + i * (W - L - R) / rows.length + 1, h = Math.abs(r.diff) * sc;
      var y = r.diff >= 0 ? mid - h : mid;
      g += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0.5, h).toFixed(1) + '" class="' + (r.diff >= 0 ? "ov-up" : "ov-down") + '"><title>' + r.age + "세(" + r.year + "): " + (r.diff >= 0 ? "+" : "") + (Math.round(r.diff * 10) / 10) + "만원/월</title></rect>";
      if (i % 5 === 0) g += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="ov-tick">' + r.age + "세</text>";
    });
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="나이별 월 실수령액 차이(' + cmp.to + "년 기준 − " + cmp.from + '년 기준)">' + g + "</svg>";
  }

  /**
   * 첫 화면 요약 카드. 금액 단위: 만원/월.
   * @param {object} sim runSimulation 결과, @param {object} state 플랜, @param {Date} now, @param {object|null} ye 연말 점검 결과(plan) 또는 null
   * @returns {Array<{id,title,value,sub,level,href}>} level: ok | warn | bad | info
   */
  function dashboardCards(sim, state, TR, now, ye) {
    var recs = sim.yearlyRecords, sm = sim.summary, out = [];
    var last = recs[recs.length - 1];
    var dep = null;
    for (var i = 0; i < recs.length; i++) if (recs[i].balances && recs[i].balances.financialTotal < 0.01) { dep = recs[i]; break; }
    out.push({ id: "net", title: "은퇴 기간 월평균 실수령액", value: Math.round(sm.avgNetCif * 100).toLocaleString("ko-KR") + "만원",
      sub: "세금·건보료를 뺀 금액(" + (state.meta && state.meta.valueMode === "real" ? "현재가치" : "명목") + ")", level: "info", href: "simulation.html" });
    out.push(dep
      ? { id: "life", title: "금융자산 유지", value: dep.age + "세에 소진", sub: "종료 나이 " + last.age + "세보다 " + (last.age - dep.age) + "년 먼저 바닥납니다", level: "bad", href: "simulation.html" }
      : { id: "life", title: "금융자산 유지", value: last.age + "세까지 유지", sub: "종료 시점 금융자산 " + Math.round(last.balances.financialTotal / 100 * 10) / 10 + "억원", level: "ok", href: "simulation.html" });
    var burden = sm.effectiveDeductionRate || 0;
    out.push({ id: "burden", title: "세금·보험료 부담률", value: (Math.round(burden * 10) / 10) + "%", sub: "수입 중 세금·건보료로 나가는 비율", level: burden > 20 ? "warn" : "info", href: "simulation.html" });
    var st = TR.staleness(now), ry = state.taxConfig && state.taxConfig.rateYear;
    var planOld = ry !== undefined && ry !== "custom" && Number(ry) < TR.latest;
    out.push({ id: "rates", title: "기준값 상태",
      value: planOld ? "플랜이 " + ry + "년 요율" : st.level === "ok" ? TR.latest + "년 기준 최신" : "점검 필요",
      sub: planOld ? "시뮬레이션에서 기준 연도를 " + TR.latest + "년으로 바꾸세요" : st.messages[0] || "마지막 대조 " + TR.checked,
      level: planOld || st.level !== "ok" ? "warn" : "ok", href: planOld ? "simulation.html" : "assumptions.html" });
    if (ye) {
      var todos = ye.checklist.filter(function (x) { return x.level === "todo"; }).length;
      out.push({ id: "yearend", title: "연말 할 일", value: todos ? todos + "개 남음" : "모두 확인", sub: "올해가 " + ye.daysLeft + "일 남았습니다", level: todos ? "warn" : "ok", href: "year-end.html" });
    } else {
      out.push({ id: "yearend", title: "연말 할 일", value: "점검 전", sub: "세액공제·ISA·금융소득 기준 확인하기", level: "info", href: "year-end.html" });
    }
    return out;
  }

  /** 목적별 바로가기 */
  var TASKS = [
    { icon: "🚀", title: "처음이에요", desc: "질문 몇 개로 내 첫 플랜 만들기", links: [["wizard.html", "시작 마법사"], ["guide.html", "사용 가이드"]] },
    { icon: "📊", title: "내 노후 현금흐름", desc: "나이별 수입·세금·잔액을 계산", links: [["simulation.html", "시뮬레이션"], ["compare.html", "플랜 비교"]] },
    { icon: "📅", title: "올해 절세", desc: "연말 전에 세액공제·금융소득 점검", links: [["year-end.html", "연말 점검"], ["tax-credit.html", "세액공제"], ["financial-income.html", "금융소득"]] },
    { icon: "🌉", title: "정년을 앞두고", desc: "퇴직 전후 할 일·기한, 퇴직금·건강보험·연금 전 공백", links: [["retire-plan.html", "정년 준비 일정"], ["severance.html", "퇴직금 IRP"], ["nhis.html", "건강보험"], ["bridge.html", "소득 공백"]] },
    { icon: "🧓", title: "65세 전후", desc: "국민연금 늘리기와 기초연금", links: [["np-extend.html", "국민연금 추가납부"], ["basic-pension.html", "기초연금"]] },
    { icon: "🎁", title: "자녀에게 넘길 때", desc: "증여·상속 세금 미리 보기", links: [["gift.html", "증여세·상속세"]] },
    { icon: "📚", title: "제도 공부", desc: "연금저축·IRP·ISA 핵심 정리", links: [["learn.html", "연금·투자 가이드"], ["links.html", "참고 링크"]] },
    { icon: "📐", title: "숫자 믿어도 되나", desc: "기준값 출처와 공식 계산기 대조", links: [["rules.html", "법령·제도 기준"], ["verify.html", "교차 검증"]] },
  ];

  global.SimulatorOverview = { seriesDefs: seriesDefs, lineChart: lineChart, compareRateYears: compareRateYears, diffBars: diffBars, dashboardCards: dashboardCards, TASKS: TASKS };

  // ---------------- 화면 연결 ----------------
  if (typeof document === "undefined" || !document.getElementById("ovCharts")) return;
  var TR = global.SimulatorTaxRates, E = global.SimulatorEngine;
  var $ = function (id) { return document.getElementById(id); };

  $("ovCharts").innerHTML = seriesDefs(TR).map(function (d) {
    var legend = d.series.length > 1 ? '<div class="ov-legend">' + d.series.map(function (s) { return '<span><i class="' + (s.alt ? "ov-sw ov-alt" : "ov-sw") + '"></i>' + esc(s.name) + "</span>"; }).join("") + "</div>" : "";
    return '<figure class="ov-fig"><figcaption>' + esc(d.title) + ' <small>(' + esc(d.unit) + ")</small></figcaption>" + legend + lineChart(d) + "</figure>";
  }).join("");
  $("ovChecked").textContent = TR.checked;

  function stateFromStorage() {
    try {
      var raw = JSON.parse(localStorage.getItem("fi_cif_simulator_last_state_v1") || "null");
      if (raw && raw.state) {
        var merge = function (base, over) {
          if (over === null || typeof over !== "object" || Array.isArray(over)) return over === undefined ? base : over;
          var o = Array.isArray(base) ? base.slice() : Object.assign({}, base);
          Object.keys(over).forEach(function (k) { o[k] = base && typeof base[k] === "object" && !Array.isArray(base[k]) ? merge(base[k], over[k]) : over[k]; });
          return o;
        };
        return { state: merge(E.createDefaultState(), raw.state), saved: true };
      }
    } catch (_) {}
    return { state: E.createDefaultState(), saved: false };
  }

  var years = TR.list().slice().sort(function (a, b) { return a - b; });
  var to = years[years.length - 1], from = years.indexOf(TR.latest) >= 0 && TR.latest !== to ? TR.latest : years[years.length - 2];
  $("ovFrom").textContent = from; $("ovTo").textContent = to;
  function renderCompare() {
    var src = stateFromStorage();
    var c = compareRateYears(E, src.state, from, to);
    var sign = function (v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + (Math.round(Math.abs(v) * 10) / 10).toLocaleString("ko-KR"); };
    $("ovSrc").textContent = src.saved ? "이 브라우저에 저장된 시뮬레이션 플랜으로 계산했습니다." : "저장된 플랜이 없어 시뮬레이션 기본값으로 계산했습니다. 시뮬레이션에서 플랜을 만든 뒤 다시 계산하세요.";
    $("ovStats").innerHTML =
      '<div class="ov-stat"><span>첫해 월 실수령액 차이</span><b class="' + (c.firstDiff < 0 ? "neg" : "") + '">' + sign(c.firstDiff) + "만원</b></div>" +
      '<div class="ov-stat"><span>기간 평균 월 차이</span><b class="' + (c.avgDiff < 0 ? "neg" : "") + '">' + sign(c.avgDiff) + "만원</b></div>" +
      '<div class="ov-stat"><span>전체 기간 합계</span><b class="' + (c.totalDiff < 0 ? "neg" : "") + '">' + sign(c.totalDiff) + "만원</b></div>";
    $("ovBars").innerHTML = diffBars(c);
    $("ovNote").textContent = "금액은 " + c.unit + " 기준이며, " + to + "년 요율을 전 기간에 적용했을 때의 차이입니다(" + to + "년 일부 값은 가정). 막대에 마우스를 올리면 나이별 값을 볼 수 있습니다.";
  }
  function renderDashboard() {
    var src = stateFromStorage();
    var sim = E.runSimulation(JSON.parse(JSON.stringify(src.state)));
    var ye = null;
    try {
      var yin = JSON.parse(localStorage.getItem("pension_yearend_v1") || "null");
      if (yin && global.SimulatorYearEnd) ye = global.SimulatorYearEnd.plan(yin, new Date());
    } catch (_) {}
    var icon = { ok: "✅", warn: "⚠️", bad: "⛔", info: "📌" };
    $("ovKpis").innerHTML = dashboardCards(sim, src.state, TR, new Date(), ye).map(function (c) {
      return '<a class="ov-kpi ov-' + c.level + '" href="' + c.href + '"><span class="ov-kpi-t">' + icon[c.level] + " " + esc(c.title) + '</span><b>' + esc(c.value) + '</b><small>' + esc(c.sub) + "</small></a>";
    }).join("");
    $("ovKpiSrc").textContent = src.saved ? "이 브라우저에 저장된 시뮬레이션 플랜 기준입니다. 카드를 누르면 자세히 볼 수 있습니다." : "저장된 플랜이 없어 기본값으로 보여 줍니다. 시뮬레이션나 시작 마법사에서 내 플랜을 만들어 보세요.";
  }
  $("ovTasks").innerHTML = TASKS.map(function (t) {
    return '<div class="ov-task"><div class="ov-task-h"><span aria-hidden="true">' + t.icon + "</span> " + esc(t.title) + '</div><p>' + esc(t.desc) + '</p><div class="ov-task-l">' +
      t.links.map(function (l) { return '<a href="' + l[0] + '">' + esc(l[1]) + " →</a>"; }).join("") + "</div></div>";
  }).join("");
  $("ovRun").addEventListener("click", function () { renderDashboard(); renderCompare(); });
  renderDashboard();
  renderCompare();
})(typeof window !== "undefined" ? window : globalThis);
