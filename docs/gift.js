/* 증여세·상속세 간이 계산기 — 자녀 결혼·주택 지원 같은 가족 지원의 세금과 공제 활용을 추정합니다. 금액 단위: 만원.
 * 기준(검색으로 확인한 2차 자료, 2026년): 증여재산공제 10년 합산 — 배우자 6억, 직계존속→성년 자녀 5천만원, 미성년 자녀 2천만원, 기타 친족 1천만원,
 *   혼인·출산 추가공제 최대 1억원(혼인신고일 전후 2년 또는 출산 2년 이내, 직계존속 증여, 2024.1.1 이후), 증여세 세율 10%(1억 이하)·20%(5억 이하, 누진공제 1천만)·
 *   30%(10억 이하, 6천만)·40%(30억 이하, 1.6억)·50%(초과, 4.6억). 신고세액공제 3%(법정기한 내 신고 시)는 현행 규정으로 알려진 값이나 확인이 필요합니다.
 * 상속세 간이: 일괄공제 5억원 + 배우자 상속공제(최소 5억원) — 확정 법령 확인이 필요한 학습 자료 기준이며 금융재산공제·동거주택공제 등 다른 공제는 반영하지 않습니다.
 * 단순화: 10년 내 이전 증여는 합산하되 이전 증여세는 같은 공제를 적용한 값으로 추정하고, 증여재산의 평가(시가·기준시가), 채무 인수 부담부증여, 이전 증여에 대한 가산세는 반영하지 않습니다.
 * 세제개편으로 공제·세율이 바뀔 수 있습니다. */
(function (global) {
  "use strict";

  var DEDUCT = { adult: 5000, minor: 2000, spouse: 60000, other: 1000 };
  var MARRIAGE = 10000;       // 혼인·출산 추가공제 한도
  var REPORT_CREDIT = 0.03;   // 신고세액공제율
  var BRACKETS = [[10000, 0.10, 0], [50000, 0.20, 1000], [100000, 0.30, 6000], [300000, 0.40, 16000], [Infinity, 0.50, 46000]];
  var ESTATE_LUMP = 50000, ESTATE_SPOUSE_MIN = 50000;

  function n(v, d, lo, hi) { v = Number(v); if (!isFinite(v)) v = d; if (lo !== undefined && v < lo) v = lo; if (hi !== undefined && v > hi) v = hi; return v; }
  function bracket(base) {
    if (base <= 0) return 0;
    for (var i = 0; i < BRACKETS.length; i++) if (base <= BRACKETS[i][0]) return base * BRACKETS[i][1] - BRACKETS[i][2];
    return 0;
  }

  /**
   * 증여 1건(증여자 1명)의 세금.
   * @param {{amount:number, relation:'adult'|'minor'|'spouse'|'other', prior10y?:number, marriage?:boolean, marriageUsed?:number, report?:boolean}} o
   */
  function giftOne(o) {
    var rel = DEDUCT[o.relation] !== undefined ? o.relation : "adult";
    var amount = n(o.amount, 0, 0), prior = n(o.prior10y, 0, 0);
    var base = DEDUCT[rel];
    var marriageAvail = o.marriage && rel === "adult" ? Math.max(0, MARRIAGE - n(o.marriageUsed, 0, 0)) : 0;
    var marriageUse = Math.min(marriageAvail, Math.max(0, amount - Math.max(0, base - prior))); // 기본공제를 먼저 쓰고 남은 증여액에 혼인·출산 공제 적용
    var total = prior + amount;
    var taxable = Math.max(0, total - base - marriageUse);
    var priorTaxable = Math.max(0, prior - base);
    var tax = Math.max(0, bracket(taxable) - bracket(priorTaxable));
    var credit = o.report ? tax * REPORT_CREDIT : 0;
    return { relation: rel, amount: amount, baseDeduction: base, marriageDeduction: marriageUse, taxable: taxable, tax: tax, reportCredit: credit, payable: tax - credit,
      effective: amount > 0 ? (tax - credit) / amount : 0, deductionLeft: Math.max(0, base - prior - amount) };
  }

  /**
   * 증여자 donors명(부모 각각)이 나눠 증여할 때 합계. 공제는 증여자별로 따로(혼인·출산 공제는 수증자 1인 합산 한도 1억원을 순서대로 소진).
   */
  function giftSplit(o) {
    var donors = Math.round(n(o.donors, 1, 1, 4));
    var per = n(o.amount, 0, 0) / donors, marriageUsed = n(o.marriageUsed, 0, 0);
    var rows = [], totalTax = 0, totalPayable = 0, totalMarriage = 0;
    for (var i = 0; i < donors; i++) {
      var r = giftOne({ amount: per, relation: o.relation, prior10y: o.prior10y, marriage: o.marriage, marriageUsed: marriageUsed, report: o.report });
      marriageUsed += r.marriageDeduction; totalMarriage += r.marriageDeduction;
      rows.push(r); totalTax += r.tax; totalPayable += r.payable;
    }
    return { rows: rows, donors: donors, amount: n(o.amount, 0, 0), tax: totalTax, payable: totalPayable, marriageDeduction: totalMarriage,
      effective: o.amount > 0 ? totalPayable / n(o.amount, 0, 0) : 0 };
  }

  /** 상속세 간이 추정(일괄공제 5억 + 배우자 공제 최소 5억). */
  function estate(o) {
    var total = n(o.estate, 0, 0), spouse = !!o.spouse;
    var deduction = ESTATE_LUMP + (spouse ? ESTATE_SPOUSE_MIN : 0);
    var taxable = Math.max(0, total - deduction);
    var tax = bracket(taxable), credit = o.report ? tax * REPORT_CREDIT : 0;
    return { estate: total, deduction: deduction, taxable: taxable, tax: tax, reportCredit: credit, payable: tax - credit, effective: total > 0 ? (tax - credit) / total : 0 };
  }

  global.SimulatorGift = { giftOne: giftOne, giftSplit: giftSplit, estate: estate, bracket: bracket, DEDUCT: DEDUCT, MARRIAGE: MARRIAGE, BRACKETS: BRACKETS };

  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("gfForm")) return;
  var man = function (v) { return Math.round(v).toLocaleString("ko-KR") + "만원"; };
  var pct = function (v) { return (v * 100).toFixed(1) + "%"; };
  var FIELDS = ["relation", "amount", "donors", "prior10y", "marriage", "marriageUsed", "report", "estate", "spouse"];
  function read() { var o = {}; FIELDS.forEach(function (k) { var e = $("gf_" + k); o[k] = e.type === "checkbox" ? e.checked : e.value; }); return o; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function render() {
    var o = read();
    $("gfMarriageWrap").hidden = !(o.relation === "adult");
    var g = giftSplit({ amount: o.amount, relation: o.relation, donors: o.donors, prior10y: o.prior10y, marriage: o.marriage && o.relation === "adult", marriageUsed: o.marriageUsed, report: o.report });
    var big = $("gfBig"), sub = $("gfSub"), notes = $("gfNotes"), body = $("gfRows");
    notes.textContent = ""; body.textContent = "";
    function note(t, warn) { notes.appendChild(el("div", "fi-note" + (warn ? " fi-warn" : ""), t)); }
    big.className = "fi-big " + (g.payable <= 0.5 ? "pos" : "warn");
    big.textContent = g.payable <= 0.5 ? "증여세 0원" : man(g.payable);
    sub.textContent = "증여 " + man(g.amount) + " · 증여자 " + g.donors + "명 · 실효세율 " + pct(g.effective) + (g.marriageDeduction > 0 ? " · 혼인·출산 공제 " + man(g.marriageDeduction) + " 활용" : "");
    g.rows.forEach(function (r, i) {
      var tr = el("tr");
      [(i + 1) + "번째 증여자", man(r.amount), man(r.baseDeduction + r.marriageDeduction), man(r.taxable), man(r.payable)].forEach(function (t) { tr.appendChild(el("td", "", t)); });
      body.appendChild(tr);
    });
    if (g.donors === 1 && o.relation === "adult" && Number(o.amount) > 5000) note("부모가 각각 증여하면 증여자별로 공제 5천만원이 따로 적용됩니다. 증여자를 2명으로 바꿔 비교해 보세요.");
    if (o.relation === "adult" && !o.marriage && Number(o.amount) > 5000) note("결혼 자금이라면 혼인신고일 전후 2년 안의 증여에 혼인·출산 추가공제(최대 1억원)를 쓸 수 있습니다.");
    note("10년 안에 같은 증여자에게 받은 증여는 합산합니다. 증여 후 10년이 지나면 공제가 다시 생기므로, 시기를 나눠 증여하는 방법도 있습니다.");
    var e = estate({ estate: o.estate, spouse: o.spouse, report: o.report });
    $("estBig").textContent = e.payable <= 0.5 ? "0원" : man(e.payable);
    $("estSub").textContent = "상속재산 " + man(e.estate) + " − 공제 " + man(e.deduction) + " = 과세표준 " + man(e.taxable) + " · 실효세율 " + pct(e.effective);
  }
  FIELDS.forEach(function (k) { var e = $("gf_" + k); e.addEventListener("input", render); e.addEventListener("change", render); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
