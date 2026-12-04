/* 퇴직 후 건강보험 — 임의계속가입(최대 36개월)과 지역가입자 보험료를 월별로 비교합니다. 금액 단위: 만원.
 * 지역가입자: 소득(근로·연금 50%, 사업 100%, 금융소득은 연 1,000만원 초과 시 전액)은 '전년도 소득'을 11월에 갱신하는 구조로 단순화하고,
 *   재산은 시뮬레이션과 같은 점수표(주택 공시가격×60%, 전월세 보증금×30%, 기본공제 1억원)를 쓰며 장기요양보험료를 더합니다.
 * 임의계속가입: 퇴직 전 12개월 평균 보수월액 × 건강보험료율에 본인 부담 비율을 곱합니다. 공단 안내는 "퇴직 전 직장에서 부담하던 수준"이라고만 설명해
 *   부담 비율(50% / 100%)을 확정하지 못했으므로 두 가정을 모두 계산합니다. 장기요양보험료는 건강보험료에 비례해 더합니다.
 * 반영하지 않은 것: 자동차(2026년부터 제외), 보험료 상·하한 세부, 소득 정정·소급, 피부양자 친족 요건, 지역 소득 점수의 세부 항목. */
(function (global) {
  "use strict";

  // 월 최저 보험료(만원): taxrates.js 최신 기준 연도 값(2026년 20,160원)
  var LOW = (function () { var TR = global.SimulatorTaxRates; var r = TR && TR.get ? TR.get(TR.latest) : null; return r && r.nhisMinMonthly ? r.nhisMinMonthly / 1e4 : 2.016; })();
  // 직장 보수월액보험료 월 상한(만원): taxrates.js 최신 기준 연도 값(2026년 9,183,480원 · 2025.12 고시)
  var CAP = (function () { var TR = global.SimulatorTaxRates; var r = TR && TR.get ? TR.get(TR.latest) : null; return r && r.nhisCapMonthly ? r.nhisCapMonthly / 1e4 : 918.348; })();
  var MONTHS = 36;      // 임의계속가입 최대 기간

  function num(v, d, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = d;
    if (lo !== undefined && v < lo) v = lo;
    if (hi !== undefined && v > hi) v = hi;
    return v;
  }
  function rates() {
    var TR = global.SimulatorTaxRates;
    var r = TR && TR.get ? TR.get(TR.latest) : null;
    return r ? { nhis: r.nhisRate / 100, ltci: r.ltciRateOfNhis / 100, point: r.nhisPointValue } : { nhis: 0.0719, ltci: 0.1314, point: 211.5 };
  }

  /** 재산보험료(월, 만원): 주택 공시가격×60% + 전월세 보증금×30% − 기본공제 1억원 → 부과점수 × 점수당 금액 */
  function propertyMonthly(houseMarket, officialRatio, deposit, point) {
    var E = global.SimulatorEngine;
    if (!E || !E._internal) return 0;
    var baseMan = houseMarket * (officialRatio / 100) * 0.6 + deposit * 0.3; // 만원, 공제 전
    if (baseMan <= 0) return 0;
    // 엔진 함수는 시세×공시비율×0.6 − 1억원(100백만원)을 계산하므로 같은 값이 되도록 시세를 환산해 넘깁니다(백만원).
    var m = baseMan / 100 / 0.6;
    return E._internal.calcNhisPropertyMonthly(m, 100, point) * 100;
  }

  function incomeForYear(iy, o) {
    var salary = iy <= -1 ? o.monthlySalary * 12 : iy === 0 ? o.monthlySalary * o.retireMonth : 0;
    var after = iy >= 1 ? o.afterWork : 0;
    return (salary + after) * 0.5 + (o.fin > 1000 ? o.fin : 0) + o.pension * 0.5 + o.business;
  }

  function localMonthly(income, propMonthly, R) {
    var inc = income <= 336 ? LOW : income / 12 * R.nhis;
    var base = Math.max(LOW, inc) + propMonthly;
    return base * (1 + R.ltci);
  }

  /** 월별 비교 */
  function calcNhis(raw) {
    raw = raw || {};
    var R = rates();
    var o = {
      retireMonth: Math.round(num(raw.retireMonth, 3, 1, 12)),
      monthlySalary: num(raw.monthlySalary, 500, 0),
      houseMarket: num(raw.houseMarket, 0, 0),
      officialRatio: num(raw.officialRatio, 69, 10, 150),
      deposit: num(raw.deposit, 0, 0),
      fin: num(raw.fin, 0, 0),
      pension: num(raw.pension, 0, 0),
      business: num(raw.business, 0, 0),
      afterWork: num(raw.afterWork, 0, 0),
    };
    var prop = propertyMonthly(o.houseMarket, o.officialRatio, o.deposit, R.point);
    var full = Math.max(LOW, Math.min(CAP, o.monthlySalary * R.nhis)); // 보수월액보험료 전체(월)
    var opt50 = full * 0.5 * (1 + R.ltci);
    var opt100 = full * 1.0 * (1 + R.ltci);
    var rows = [], tot = { local: 0, opt50: 0, opt100: 0 }, byYear = [{ local: 0, opt50: 0, opt100: 0 }, { local: 0, opt50: 0, opt100: 0 }, { local: 0, opt50: 0, opt100: 0 }];
    for (var i = 1; i <= MONTHS + 1; i++) {
      var a = o.retireMonth + i;
      var yr = Math.floor((a - 1) / 12), cm = ((a - 1) % 12) + 1;
      var iy = cm >= 11 ? yr : yr - 1; // 11월부터 그해 소득, 10월까지는 전년도 소득
      var inc = incomeForYear(iy, o);
      var loc = localMonthly(inc, prop, R);
      var row = { i: i, calMonth: cm, incomeYear: iy, assessedIncome: inc, local: loc, opt50: opt50, opt100: opt100, property: prop };
      if (i <= MONTHS) {
        tot.local += loc; tot.opt50 += opt50; tot.opt100 += opt100;
        var y = byYear[Math.floor((i - 1) / 12)];
        y.local += loc; y.opt50 += opt50; y.opt100 += opt100;
      }
      rows.push(row);
    }
    var verdict;
    if (tot.opt100 < tot.local) verdict = "both";
    else if (tot.opt50 < tot.local) verdict = "depends";
    else verdict = "local";
    return {
      input: o, rates: R, rows: rows, total: tot, byYear: byYear, verdict: verdict,
      propertyMonthly: prop, optMonthly50: opt50, optMonthly100: opt100,
      saving50: tot.local - tot.opt50, saving100: tot.local - tot.opt100,
      afterMonthly: rows[rows.length - 1].local, // 36개월 뒤 지역가입자 월 보험료(예상)
    };
  }

  /** 피부양자(자녀·배우자 등 직장가입자에게 얹히기) 가능성 점검 — 소득·재산 기준만. 친족 관계·부양 요건은 확인하지 않습니다. */
  function dependentCheck(raw) {
    var o = raw || {};
    var income = num(o.income, 0, 0);
    var property = num(o.propertyBase, 0, 0); // 재산세 과세표준 합계(만원)
    var business = num(o.business, 0, 0);
    var reasons = [];
    if (business > 0) reasons.push("사업소득이 있으면 피부양자가 될 수 없습니다.");
    if (income > 2000) reasons.push("연 소득 합계가 2,000만원을 넘습니다.");
    if (property > 90000) reasons.push("재산 과세표준이 9억원을 넘습니다.");
    else if (property > 54000 && income > 1000) reasons.push("재산 과세표준이 5.4억원~9억원이면 연 소득이 1,000만원 이하여야 합니다.");
    return { ok: reasons.length === 0, reasons: reasons };
  }

  global.SimulatorNhis = { calcNhis: calcNhis, dependentCheck: dependentCheck, MONTHS: MONTHS, LOW: LOW, CAP: CAP };

  // ---------------- 화면 연결 ----------------
  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("nhForm")) return;
  var fmt = function (v) { return Math.round(v).toLocaleString("ko-KR"); };
  var f1 = function (v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR"); };
  var FIELDS = ["retireMonth", "monthlySalary", "houseMarket", "officialRatio", "deposit", "fin", "pension", "business", "afterWork"];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function row(body, cells, cls) { var tr = el("tr", cls || ""); cells.forEach(function (t) { tr.appendChild(el("td", "", t)); }); body.appendChild(tr); }

  function render() {
    var o = {}; FIELDS.forEach(function (k) { o[k] = $("nh_" + k).value; });
    var r = calcNhis(o);
    var big = $("nhBig"), sub = $("nhBigSub"), notes = $("nhNotes");
    notes.textContent = "";
    function note(t, warn) { notes.appendChild(el("div", "fi-note" + (warn ? " fi-warn" : ""), t)); }
    if (r.verdict === "both") {
      big.className = "fi-big pos"; big.textContent = "임의계속가입이 유리";
      sub.textContent = "36개월 합계로 지역가입자 " + fmt(r.total.local) + "만원, 임의계속 " + fmt(r.total.opt100) + "~" + fmt(r.total.opt50) + "만원(부담 100%~50% 가정)이라 어느 쪽 가정이든 임의계속이 적습니다.";
    } else if (r.verdict === "depends") {
      big.className = "fi-big warn"; big.textContent = "부담 비율에 따라 달라집니다";
      sub.textContent = "지역가입자 " + fmt(r.total.local) + "만원, 임의계속 " + fmt(r.total.opt50) + "만원(본인 부담 50% 가정) ~ " + fmt(r.total.opt100) + "만원(100% 가정). 공단에 두 보험료를 비교 요청해 확인하세요.";
    } else {
      big.className = "fi-big neg"; big.textContent = "지역가입자가 더 쌉니다";
      sub.textContent = "36개월 합계로 지역가입자 " + fmt(r.total.local) + "만원, 임의계속 " + fmt(r.total.opt50) + "~" + fmt(r.total.opt100) + "만원이라 임의계속가입의 이점이 없습니다.";
    }
    note("임의계속 보험료는 퇴직 전 12개월 평균 보수월액 " + fmt(r.input.monthlySalary) + "만원 기준 월 " + f1(r.optMonthly50) + "만원(본인 50%) ~ " + f1(r.optMonthly100) + "만원(100%)이고 36개월 동안 같습니다. 지역가입자는 소득이 줄어드는 시점에 따라 달라지며 재산 보험료는 월 " + f1(r.propertyMonthly) + "만원입니다.");
    note("36개월이 끝나 지역가입자가 되면 월 약 " + f1(r.afterMonthly) + "만원(입력한 재산·소득 기준)입니다. 건강보험료를 줄이려면 금융소득 1,000만원 선, 재산 변동, 자녀 직장가입자의 피부양자 가능성을 함께 점검하세요.");
    note("신청 기한: 퇴직 후 처음 받은 지역보험료 고지서의 납부기한에서 2개월이 지나기 전까지입니다. 기한을 넘기면 신청할 수 없습니다. 자격: 퇴직 전 18개월 중 직장가입자로 통산 1년 이상.", true);

    var ys = $("nhYears"); ys.textContent = "";
    r.byYear.forEach(function (y, k) { row(ys, [(k + 1) + "년차", fmt(y.local), fmt(y.opt50), fmt(y.opt100)]); });
    row(ys, ["합계", fmt(r.total.local), fmt(r.total.opt50), fmt(r.total.opt100)], "fi-cur");

    var body = $("nhRows"); body.textContent = "";
    var yb = r.input.retireMonth;
    r.rows.forEach(function (x) {
      var cheaper = Math.min(x.local, x.opt50) === x.local ? "지역" : "임의계속";
      row(body, [x.i + "개월차" + (x.i > 36 ? " (전환 후)" : ""), f1(x.local), f1(x.opt50), f1(x.opt100), cheaper]);
    });

    var d = dependentCheck({
      income: (Number(o.fin) || 0) + (Number(o.pension) || 0) + (Number(o.afterWork) || 0) + (Number(o.business) || 0),
      propertyBase: (Number(o.houseMarket) || 0) * ((Number(o.officialRatio) || 0) / 100) * 0.6 + (Number(o.deposit) || 0) * 0.3,
      business: Number(o.business) || 0,
    });
    var dep = $("nhDep"); dep.textContent = "";
    dep.appendChild(el("div", "fi-note" + (d.ok ? "" : " fi-warn"), d.ok ? "입력한 소득·재산은 피부양자 기준(소득 연 2,000만원 이하, 재산 과세표준 5.4억원 이하 등)을 충족합니다. 자녀·배우자가 직장가입자이고 친족 요건이 맞으면 보험료 0원이 될 수 있습니다." : "피부양자가 되기 어렵습니다: " + d.reasons.join(" ")));
  }
  FIELDS.forEach(function (k) { $("nh_" + k).addEventListener("input", render); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
