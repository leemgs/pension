/* 퇴직금 → IRP 이전 시뮬레이션 — 퇴직소득세(근속연수공제·환산급여공제·연분연승)와 IRP 이전 후 연금수령 시 세금을 계산합니다.
 * 금액 단위: 만원. 근속연수 공제표는 2020년 이후 퇴직 기준, 세율은 소득세 기본세율(지방소득세 10% 별도)입니다.
 * 단순화: 해당 연도의 다른 소득, 연금소득 분리과세 1,500만원 초과 시 종합과세·16.5% 선택, 부분 이전, 2년차 이후 법령 개정은 반영하지 않습니다.
 * 연금수령 순서는 이연퇴직소득 → 운용수익으로 가정하고, 연금수령 한도(평가액÷(11−연차)×120%)를 넘는 부분은 연금외수령(감면 없음)으로 봅니다. */
(function (global) {
  "use strict";

  var LOCAL = 0.1;
  // 소득세 기본세율 과세표준(만원) 구간: [상한, 세율, 누진공제]
  var BRACKETS = [[1400, 0.06, 0], [5000, 0.15, 126], [8800, 0.24, 576], [15000, 0.35, 1544], [30000, 0.38, 1994], [50000, 0.40, 2594], [100000, 0.42, 3594], [Infinity, 0.45, 6594]];

  function n(v, d, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = d;
    if (lo !== undefined && v < lo) v = lo;
    if (hi !== undefined && v > hi) v = hi;
    return v;
  }
  function progressive(base) {
    if (base <= 0) return 0;
    for (var i = 0; i < BRACKETS.length; i++) if (base <= BRACKETS[i][0]) return base * BRACKETS[i][1] - BRACKETS[i][2];
    return 0;
  }
  // 근속연수공제(만원): 5년 이하 100만×년, 5~10년 500+200×(년−5), 10~20년 1,500+250×(년−10), 20년 초과 4,000+300×(년−20)
  function tenureDeduction(y) {
    if (y <= 5) return 100 * y;
    if (y <= 10) return 500 + 200 * (y - 5);
    if (y <= 20) return 1500 + 250 * (y - 10);
    return 4000 + 300 * (y - 20);
  }
  // 환산급여공제(만원): 800 이하 100%, 800~7,000 60%, 7,000~1억 55%, 1억~3억 45%, 3억 초과 35%
  function convertedDeduction(c) {
    if (c <= 800) return c;
    if (c <= 7000) return 800 + (c - 800) * 0.6;
    if (c <= 10000) return 4520 + (c - 7000) * 0.55;
    if (c <= 30000) return 6170 + (c - 10000) * 0.45;
    return 15170 + (c - 30000) * 0.35;
  }

  /** 퇴직소득세(연분연승). severance 퇴직급여(만원), years 근속연수(1년 미만 올림) */
  function retirementTax(severance, years) {
    severance = n(severance, 0, 0);
    years = Math.max(1, Math.ceil(n(years, 1, 0)));
    var td = tenureDeduction(years);
    var after = Math.max(0, severance - td);
    var conv = after * 12 / years;
    var cd = convertedDeduction(conv);
    var base = Math.max(0, conv - cd);
    var convTax = progressive(base);
    var tax = convTax * years / 12;
    return {
      severance: severance, years: years, tenureDeduction: td, converted: conv, convertedDeduction: cd, taxBase: base,
      convertedTax: convTax, tax: tax, localTax: tax * LOCAL, total: tax * (1 + LOCAL),
      effectiveRate: severance > 0 ? tax * (1 + LOCAL) / severance : 0,
    };
  }

  function growthRate(age) { return age < 70 ? 0.055 : age < 80 ? 0.044 : 0.033; }

  /**
   * IRP로 이전해 startAge부터 payoutYears년 동안 나눠 받을 때의 세금.
   * @param {{severance:number, years:number, transferRatio:number, startAge:number, payoutYears:number, returnRate:number}} o
   */
  function pensionPlan(o) {
    o = o || {};
    var rt = retirementTax(o.severance, o.years);
    var ratio = n(o.transferRatio, 100, 0, 100) / 100;
    var transfer = rt.severance * ratio;
    var deferredTax = rt.total * ratio;             // 이전분에 해당하는 퇴직소득세(지방세 포함) = 과세이연
    var paidNowTax = rt.total - deferredTax;         // 이전하지 않은 부분은 지금 납부
    var startAge = Math.round(n(o.startAge, 55, 55, 80));
    var N = Math.round(n(o.payoutYears, 20, 1, 50));
    var r = n(o.returnRate, 3, -5, 15) / 100;
    var bal = transfer, ret = transfer;
    var rows = [], totalPay = 0, totalTaxRet = 0, totalTaxGrowth = 0, totalTaxExcess = 0;
    for (var k = 1; k <= N; k++) {
      var age = startAge + k - 1;
      var pay = bal / (N - k + 1);
      var limit = k <= 10 ? bal / (11 - k) * 1.2 : Infinity;
      var within = Math.min(pay, limit), extra = pay - within;
      var rate = k <= 10 ? 0.7 : 0.6;
      // 이연퇴직소득 먼저, 그다음 운용수익. 한도 이내분을 먼저 배정합니다.
      var wRet = Math.min(within, ret), wGrow = within - wRet;
      var ret2 = ret - wRet;
      var eRet = Math.min(extra, ret2), eGrow = extra - eRet;
      ret = ret2 - eRet;
      var tRet = transfer > 0 ? deferredTax * (wRet / transfer) * rate : 0;
      var tExcess = transfer > 0 ? deferredTax * (eRet / transfer) : 0;       // 연금외수령: 감면 없음
      var tGrowth = wGrow * growthRate(age) + eGrow * 0.165;
      totalTaxRet += tRet; totalTaxExcess += tExcess; totalTaxGrowth += tGrowth;
      totalPay += pay;
      var tax = tRet + tExcess + tGrowth;
      rows.push({ year: k, age: age, open: bal, pay: pay, taxRetirement: tRet + tExcess, taxGrowth: tGrowth, tax: tax, net: pay - tax, overLimit: extra > 0.0001 });
      bal = (bal - pay) * (1 + r);
    }
    var pensionTax = totalTaxRet + totalTaxExcess + totalTaxGrowth;
    var fullRetTaxNoCut = deferredTax;               // 감면이 없었다면(일시금) 냈을 이전분 퇴직소득세
    return {
      retirement: rt, transfer: transfer, deferredTax: deferredTax, paidNowTax: paidNowTax,
      rows: rows, totalPay: totalPay, retirementTaxInPension: totalTaxRet + totalTaxExcess, growthTax: totalTaxGrowth,
      pensionTax: pensionTax, taxSaved: fullRetTaxNoCut - (totalTaxRet + totalTaxExcess),
      anyOverLimit: rows.some(function (x) { return x.overLimit; }),
      totalTax: paidNowTax + pensionTax, input: { startAge: startAge, payoutYears: N, transferRatio: ratio * 100, returnRate: r * 100 },
    };
  }

  /** 일시금으로 받을 때(IRP 이전 없음, 또는 55세 전 해지): 퇴직소득세 전액 + 이전분 운용수익은 기타소득 16.5% */
  function lumpSum(o) {
    var rt = retirementTax(o.severance, o.years);
    return { retirementTax: rt.total, net: rt.severance - rt.total, effectiveRate: rt.effectiveRate };
  }

  function compareYears(o, list) {
    return (list || [5, 10, 15, 20, 25, 30]).map(function (y) {
      var p = pensionPlan({ severance: o.severance, years: o.years, transferRatio: o.transferRatio, startAge: o.startAge, payoutYears: y, returnRate: o.returnRate });
      return { payoutYears: y, totalTax: p.totalTax, taxSaved: p.taxSaved, overLimit: p.anyOverLimit, pensionTax: p.pensionTax };
    });
  }

  global.SimulatorSeverance = { retirementTax: retirementTax, pensionPlan: pensionPlan, lumpSum: lumpSum, compareYears: compareYears, tenureDeduction: tenureDeduction, convertedDeduction: convertedDeduction, progressive: progressive };

  // ---------------- 화면 연결 ----------------
  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("svForm")) return;
  var fmt = function (v) { return Math.round(v).toLocaleString("ko-KR"); };
  var pct = function (v) { return (v * 100).toFixed(1) + "%"; };
  var FIELDS = ["severance", "years", "transferRatio", "startAge", "payoutYears", "returnRate"];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function row(body, cells, cls) { var tr = el("tr", cls || ""); cells.forEach(function (t) { tr.appendChild(el("td", "", t)); }); body.appendChild(tr); }

  function render() {
    var o = {}; FIELDS.forEach(function (k) { o[k] = $("sv_" + k).value; });
    var rt = retirementTax(o.severance, o.years);
    var p = pensionPlan(o);
    var lump = lumpSum(o);
    $("svBig").textContent = fmt(rt.total) + "만원";
    $("svBigSub").textContent = "일시금으로 받을 때 퇴직소득세(지방소득세 포함). 실효세율 " + pct(rt.effectiveRate) + " · 퇴직급여 " + fmt(rt.severance) + "만원, 근속 " + rt.years + "년";
    var steps = $("svSteps"); steps.textContent = "";
    [["퇴직급여", rt.severance], ["− 근속연수공제", rt.tenureDeduction], ["= 환산급여 (×12÷근속연수)", rt.converted], ["− 환산급여공제", rt.convertedDeduction], ["= 과세표준", rt.taxBase], ["환산산출세액 (기본세율)", rt.convertedTax], ["산출세액 (×근속연수÷12)", rt.tax], ["지방소득세 10%", rt.localTax]].forEach(function (s) { row(steps, [s[0], fmt(s[1]) + "만원"]); });

    var notes = $("svNotes"); notes.textContent = "";
    function note(t, warn) { notes.appendChild(el("div", "fi-note" + (warn ? " fi-warn" : ""), t)); }
    note("IRP로 이전하면 퇴직소득세 " + fmt(p.deferredTax) + "만원의 납부가 미뤄집니다. " + p.input.startAge + "세부터 " + p.input.payoutYears + "년 나눠 받으면 퇴직소득세는 " + fmt(p.retirementTaxInPension) + "만원으로 " + fmt(p.taxSaved) + "만원이 줄어듭니다(연금수령 1~10년차 30%, 11년차부터 40% 감면).");
    if (p.anyOverLimit) note("수령 기간이 짧아 연금수령 한도(평가액÷(11−연차)×120%)를 넘는 해가 있습니다. 넘는 부분은 연금외수령으로 감면 없이 과세됩니다. 수령 기간을 늘려 보세요.", true);
    if (p.paidNowTax > 0.5) note("이전하지 않은 " + fmt(rt.severance - p.transfer) + "만원에 대한 퇴직소득세 " + fmt(p.paidNowTax) + "만원은 지금 납부합니다.", false);
    note("55세 전에 IRP를 해지하거나 인출하면 이연퇴직소득에 감면 없이 퇴직소득세를 내고, 이전 후 운용수익은 기타소득세 16.5%가 붙습니다. 일시금 수령과 같은 " + fmt(lump.retirementTax) + "만원이 기준이 됩니다.", true);

    var cmp = $("svCompare"); cmp.textContent = "";
    compareYears(o).forEach(function (c) {
      row(cmp, [c.payoutYears + "년", fmt(c.pensionTax) + "만원", fmt(c.taxSaved) + "만원", (c.overLimit ? "한도 초과 ⚠️" : "한도 이내")], Number(o.payoutYears) === c.payoutYears ? "fi-cur" : "");
    });

    var body = $("svRows"); body.textContent = "";
    p.rows.forEach(function (x) { row(body, [x.year + "년차 (" + x.age + "세)", fmt(x.pay), fmt(x.taxRetirement), fmt(x.taxGrowth), fmt(x.net)], x.overLimit ? "br-short" : ""); });
    $("svTotal").textContent = "총 연금 수령 " + fmt(p.totalPay) + "만원 · 세금 합계 " + fmt(p.pensionTax) + "만원(퇴직소득분 " + fmt(p.retirementTaxInPension) + " + 운용수익분 " + fmt(p.growthTax) + ")";
    $("svRate").textContent = (rt.effectiveRate * 100 / 1.1).toFixed(1);
  }
  FIELDS.forEach(function (k) { $("sv_" + k).addEventListener("input", render); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
