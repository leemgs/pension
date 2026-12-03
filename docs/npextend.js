/* 국민연금 추가 납부(임의계속가입 등) 효과 계산기 — 보험료를 더 내면 연금이 얼마나 늘고 몇 년 만에 본전인지 추정합니다. 금액 단위: 백만원(월).
 * 근사식: 가입 1년 추가 시 월 연금 증가분 ≈ (소득대체율 ÷ 40) × (A값 + 납부 기준소득월액) ÷ 2.
 *   (가입기간 40년, 본인 평균소득이 A값과 같을 때 소득대체율만큼 받는 구조를 1년 단위로 쪼갠 것으로, 실제 기본연금액 산식과 정확히 같지 않습니다.)
 * 기준(2026): A값 월 3,193,511원, 소득대체율 43%(2026.1.1 이후 가입기간), 임의계속가입 보험료율 9.5% 전액 본인 부담, 신청은 65세 전날까지.
 * 단순화: 물가 연동·할인율은 반영하지 않고(연금은 물가에 연동되고 보험료는 명목이므로 손익분기는 다소 보수적), 보험료 소득공제·세액공제 효과, 부양가족연금, 조기·연기 수령 증감은 반영하지 않습니다. */
(function (global) {
  "use strict";

  var A_VALUE = 3.193511;     // 2026년 A값(월, 백만원)
  var REPLACE = 0.43;         // 소득대체율(2026.1.1 이후 가입기간)
  var RATE = 0.095;           // 보험료율 9.5%
  var INCOME_MIN = 0.4;       // 기준소득월액 하한(백만원)
  var INCOME_CAP = 6.59;      // 기준소득월액 상한(백만원, 2026.7~)
  var MIN_YEARS = 10;         // 노령연금 최소 가입기간

  function n(v, d, lo, hi) { v = Number(v); if (!isFinite(v)) v = d; if (lo !== undefined && v < lo) v = lo; if (hi !== undefined && v > hi) v = hi; return v; }

  /**
   * @param {{currentYears:number, currentMonthlyPension:number, extraYears:number, monthlyIncome:number, startAge:number, endAge?:number}} raw
   *   currentYears 지금까지 가입기간(년), currentMonthlyPension 공단 조회 예상 월 연금(백만원), extraYears 추가 납부 년수(0~10),
   *   monthlyIncome 납부 기준 월 소득(백만원, 하한·상한 적용), startAge 연금 수령 시작 나이
   */
  function calcExtra(raw) {
    raw = raw || {};
    var cur = n(raw.currentYears, 0, 0, 50), base = n(raw.currentMonthlyPension, 0, 0, 20);
    var extra = Math.round(n(raw.extraYears, 0, 0, 10)), income = n(raw.monthlyIncome, 0, 0);
    var X = Math.max(INCOME_MIN, Math.min(INCOME_CAP, income));
    var startAge = Math.round(n(raw.startAge, 65, 60, 70));
    var monthlyPay = X * RATE;
    var totalPaid = monthlyPay * 12 * extra;
    var perYear = (REPLACE / 40) * (A_VALUE + X) / 2;           // 1년 추가 시 월 연금 증가분
    var delta = perYear * extra;                                  // 월 연금 증가분(현재가치)
    var annualGain = delta * 12;
    var breakEvenYears = annualGain > 0 ? totalPaid / annualGain : null;
    var totalYears = cur + extra;
    var cum = function (age) { return Math.max(0, age - startAge) * annualGain; };
    var ages = [75, 80, 85, 90].map(function (a) { return { age: a, cumGain: cum(a), net: cum(a) - totalPaid }; });
    return {
      income: X, incomeClamped: X !== income, monthlyPay: monthlyPay, totalPaid: totalPaid,
      perYear: perYear, delta: delta, newMonthlyPension: base + delta, increasePct: base > 0 ? delta / base : null,
      breakEvenYears: breakEvenYears, breakEvenAge: breakEvenYears === null ? null : startAge + breakEvenYears,
      ages: ages, totalYears: totalYears, belowMin: totalYears < MIN_YEARS, startAge: startAge,
      // 월 보험료 1만원당 월 연금 증가(참고)
      ratioPerMonth: monthlyPay > 0 ? delta / (monthlyPay * 12 * extra) * 12 : null,
    };
  }

  global.SimulatorNpExtend = { calcExtra: calcExtra, A_VALUE: A_VALUE, REPLACE: REPLACE, RATE: RATE, INCOME_MIN: INCOME_MIN, INCOME_CAP: INCOME_CAP, MIN_YEARS: MIN_YEARS };

  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("neForm")) return;
  var f1 = function (v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR"); };
  var man = function (v) { return Math.round(v * 100).toLocaleString("ko-KR") + "만원"; };
  var FIELDS = ["currentYears", "currentMonthlyPension", "extraYears", "monthlyIncome", "startAge"];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function render() {
    var o = {}; FIELDS.forEach(function (k) { o[k] = $("ne_" + k).value; });
    // 화면 입력은 만원 단위 → 백만원
    var r = calcExtra({ currentYears: o.currentYears, currentMonthlyPension: Number(o.currentMonthlyPension) / 100, extraYears: o.extraYears, monthlyIncome: Number(o.monthlyIncome) / 100, startAge: o.startAge });
    var big = $("neBig"), sub = $("neSub"), notes = $("neNotes"), body = $("neRows");
    notes.textContent = ""; body.textContent = "";
    function note(t, warn) { notes.appendChild(el("div", "fi-note" + (warn ? " fi-warn" : ""), t)); }
    if (Number(o.extraYears) <= 0) {
      big.className = "fi-big warn"; big.textContent = "추가 납부 기간을 입력하세요";
      sub.textContent = "임의계속가입은 60세 이후 65세 전날까지 신청할 수 있어 보통 최대 5년입니다.";
      return;
    }
    var be = r.breakEvenAge;
    big.className = "fi-big " + (be !== null && be <= 85 ? "pos" : "warn");
    big.textContent = be === null ? "-" : "본전 " + f1(be) + "세";
    sub.textContent = "총 보험료 " + man(r.totalPaid) + "(월 " + man(r.monthlyPay) + " × " + o.extraYears + "년)를 내면 월 연금이 약 " + man(r.delta) + " 늘어(" + man(r.newMonthlyPension) + (r.increasePct !== null ? ", +" + Math.round(r.increasePct * 100) + "%" : "") + ") " + f1(r.breakEvenYears) + "년 만에 본전입니다.";
    if (r.incomeClamped) note("납부 기준소득월액은 하한 " + man(INCOME_MIN) + "~상한 " + man(INCOME_CAP) + " 범위로 조정되어 " + man(r.income) + "로 계산했습니다.");
    if (r.belowMin) note("총 가입기간이 " + r.totalYears + "년으로 10년 미만이면 노령연금을 받을 수 없습니다(반환일시금 대상). 반환일시금을 받으면 임의계속가입이 막힙니다.", true);
    note("오래 살수록 유리합니다. 연금은 물가에 연동되지만 이 계산은 물가·할인율을 반영하지 않아 본전 나이를 보수적으로(늦게) 봅니다.");
    r.ages.forEach(function (a) {
      var tr = el("tr", a.net >= 0 ? "" : "br-short");
      [a.age + "세까지", man(a.cumGain), (a.net >= 0 ? "+" : "−") + man(Math.abs(a.net))].forEach(function (t) { tr.appendChild(el("td", "", t)); });
      body.appendChild(tr);
    });
  }
  FIELDS.forEach(function (k) { $("ne_" + k).addEventListener("input", render); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
