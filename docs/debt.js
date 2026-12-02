/* 대출 상환 계산: 잔액·연이율·남은 기간으로 연 상환액(원리금균등)과 총 이자를 계산합니다. 금액 단위는 호출하는 쪽과 같습니다(시뮬레이터는 백만원).
 * 단순화: 연 1회 상환(월 상환액×12와 거의 같지 않을 수 있음: 월 단위로 계산한 뒤 ×12 합니다), 중도상환·금리 변동·거치기간은 반영하지 않습니다. */
(function (global) {
  "use strict";
  function num(v, d, lo, hi) { v = Number(v); if (!isFinite(v)) v = d; if (lo !== undefined && v < lo) v = lo; if (hi !== undefined && v > hi) v = hi; return v; }

  /** @param {{balance:number, ratePct:number, years:number, method?:'annuity'|'principal'}} o */
  function loanPlan(o) {
    o = o || {};
    var P = num(o.balance, 0, 0), r = num(o.ratePct, 0, 0, 30) / 100 / 12, years = Math.round(num(o.years, 10, 1, 40)), n = years * 12;
    var method = o.method === "principal" ? "principal" : "annuity";
    var yearly = [], paid = 0, bal = P, interest = 0;
    var pm = r === 0 ? P / n : P * r / (1 - Math.pow(1 + r, -n)); // 원리금균등 월 상환액
    var monthlyPrincipal = P / n;
    for (var y = 0; y < years; y++) {
      var pay = 0;
      for (var m = 0; m < 12; m++) {
        var i = bal * r;
        var p = method === "annuity" ? pm - i : monthlyPrincipal;
        var total = method === "annuity" ? pm : p + i;
        bal = Math.max(0, bal - p);
        pay += total; interest += i;
      }
      paid += pay;
      yearly.push({ year: y + 1, payment: pay, balanceEnd: bal });
    }
    return {
      balance: P, ratePct: num(o.ratePct, 0, 0, 30), years: years, method: method,
      monthlyFirst: method === "annuity" ? pm : monthlyPrincipal + P * r,
      yearlyFirst: yearly.length ? yearly[0].payment : 0,
      yearly: yearly, totalPaid: paid, totalInterest: interest,
    };
  }
  global.SimulatorDebt = { loanPlan: loanPlan };
})(typeof window !== "undefined" ? window : globalThis);
