/* 소득 공백 브리지 플래너 — 퇴직 후 연금계좌(55세)·국민연금(65세) 수령 전까지를 일반 자산·재취업 소득으로 버틸 수 있는지 계산합니다.
 * 금액 단위: 만원, 모두 '현재가치(오늘 돈의 가치)' 기준입니다. 일반 자산의 수익률은 물가를 뺀 실질수익률로 바꿔 계산합니다.
 * 단순화: 세금·건강보험료는 생활비에 포함해 입력한다고 가정하고 따로 계산하지 않습니다. 정밀한 세금·건보료·자산별 인출 순서는 시뮬레이터를 쓰세요. */
(function (global) {
  "use strict";

  var ACCOUNT_AGE = 55; // 연금계좌(IRP·연금저축·DC)에서 연금수령이 가능한 나이

  function num(v, d, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = d;
    if (lo !== undefined && v < lo) v = lo;
    if (hi !== undefined && v > hi) v = hi;
    return v;
  }

  /**
   * @param {object} in 만원 단위 입력
   *  retireAge 퇴직 나이, endAge 계산 종료 나이, monthlyLiving 월 생활비(건보료 포함),
   *  liquid 일반·현금성 자산, liquidReturn 명목 수익률(%), inflation 물가상승률(%),
   *  workMonthly 재취업 월 세후소득, workStartAge, workYears,
   *  accountMonthly 연금계좌에서 55세부터 받는 월 금액, accountYears 수령 연수,
   *  npAge 국민연금 개시 나이, npMonthly 국민연금 월 수령액
   */
  function calcBridge(raw) {
    raw = raw || {};
    var retireAge = Math.round(num(raw.retireAge, 51, 30, 80));
    var endAge = Math.round(num(raw.endAge, 95, retireAge + 1, 110));
    var living = num(raw.monthlyLiving, 300, 0);
    var inflation = num(raw.inflation, 2.2, 0, 15);
    var ret = num(raw.liquidReturn, 4, -10, 20);
    var real = (1 + ret / 100) / (1 + inflation / 100) - 1;
    var liquid = num(raw.liquid, 0, 0);
    var workMonthly = num(raw.workMonthly, 0, 0);
    var workStart = Math.round(num(raw.workStartAge, retireAge + 1, retireAge, 100));
    var workYears = Math.round(num(raw.workYears, 0, 0, 60));
    var acctMonthly = num(raw.accountMonthly, 0, 0);
    var acctYears = Math.round(num(raw.accountYears, 20, 1, 60));
    var npAge = Math.round(num(raw.npAge, 65, 60, 70));
    var npMonthly = num(raw.npMonthly, 0, 0);

    var rows = [];
    var bal = liquid;
    var depletionAge = null;
    var gapSum = 0, gapPV = 0;
    var balAt55 = retireAge >= ACCOUNT_AGE ? liquid : null;
    var balAtNp = null;
    var unfundedTotal = 0;
    var firstShortBefore55 = null;

    for (var age = retireAge; age <= endAge; age++) {
      var need = living * 12;
      var work = age >= workStart && age < workStart + workYears ? workMonthly * 12 : 0;
      var acct = age >= ACCOUNT_AGE && age < ACCOUNT_AGE + acctYears ? acctMonthly * 12 : 0;
      var np = age >= npAge ? npMonthly * 12 : 0;
      var gap = need - work - acct - np; // 양수 = 모자람, 음수 = 남음
      if (age === ACCOUNT_AGE && balAt55 === null) balAt55 = bal;
      if (age === npAge) balAtNp = bal;
      if (age < ACCOUNT_AGE && gap > 0) {
        gapSum += gap;
        gapPV += gap / Math.pow(1 + real, age - retireAge);
      }
      var open = bal;
      var interest = open > 0 ? open * real : 0;
      var next = open + interest - gap;
      var unfunded = 0;
      if (next < 0) { unfunded = -next; next = 0; unfundedTotal += unfunded; if (depletionAge === null) depletionAge = age; if (age < ACCOUNT_AGE && firstShortBefore55 === null) firstShortBefore55 = age; }
      bal = next;
      rows.push({
        age: age,
        phase: age < ACCOUNT_AGE ? "gap" : age < npAge ? "account" : "np",
        need: need, work: work, account: acct, np: np, gap: gap, interest: interest, balance: bal, unfunded: unfunded,
      });
    }

    var gapYears = Math.max(0, ACCOUNT_AGE - retireAge);
    return {
      input: { retireAge: retireAge, endAge: endAge, monthlyLiving: living, realReturn: real },
      rows: rows,
      gapYears: gapYears,
      gapSum: gapSum,               // 55세 전 부족액 합계(현재가치)
      gapPV: gapPV,                 // 55세 전 부족액의 현재가치 합(= 소득 공백을 건너려면 지금 필요한 일반 자산)
      surplusAtStart: liquid - gapPV, // 현재 일반 자산 − 필요한 금액 (양수면 여유)
      balanceAt55: balAt55,
      balanceAtNp: balAtNp,
      depletionAge: depletionAge,
      shortBefore55: firstShortBefore55 !== null,
      firstShortBefore55: firstShortBefore55,
      bridgeOk: firstShortBefore55 === null,
      lifetimeOk: depletionAge === null,
      unfundedTotal: unfundedTotal,
      // 연금계좌 수령이 시작된 뒤 국민연금 시작 전까지 매달 모자라는 평균 금액(일반 자산을 쓰기 전)
      monthlyGapAccountPhase: (function () {
        var s = 0, c = 0;
        rows.forEach(function (r) { if (r.phase === "account") { s += r.gap; c++; } });
        return c ? Math.max(0, s / c / 12) : 0;
      })(),
    };
  }

  global.SimulatorBridge = { calcBridge: calcBridge, ACCOUNT_AGE: ACCOUNT_AGE };

  // ---------------- 화면 연결 (브라우저에서만) ----------------
  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("brForm")) return;

  var fmt = function (v) { return Math.round(v).toLocaleString("ko-KR"); };
  var eok = function (v) { // 만원 → "x.x억원" 또는 "x,xxx만원"
    var a = Math.abs(v);
    return (v < 0 ? "-" : "") + (a >= 10000 ? (a / 10000).toFixed(1).replace(/\.0$/, "") + "억원" : fmt(a) + "만원");
  };
  var FIELDS = ["retireAge", "endAge", "monthlyLiving", "liquid", "liquidReturn", "inflation", "workMonthly", "workStartAge", "workYears", "accountMonthly", "accountYears", "npAge", "npMonthly"];

  function read() {
    var o = {};
    FIELDS.forEach(function (k) { o[k] = $("br_" + k).value; });
    return o;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function note(box, text, warn) { box.appendChild(el("div", "fi-note" + (warn ? " fi-warn" : ""), text)); }

  var PHASE = { gap: "공백(연금계좌 수령 불가)", account: "연금계좌 수령", np: "국민연금 병행" };

  function render() {
    var r = calcBridge(read());
    var big = $("brBig"), sub = $("brBigSub"), notes = $("brNotes"), body = $("brRows");
    notes.textContent = ""; body.textContent = "";
    big.className = "fi-big " + (r.lifetimeOk ? "pos" : r.bridgeOk ? "warn" : "neg");
    if (r.gapYears === 0) {
      big.textContent = "이미 55세 이상입니다";
      sub.textContent = "연금계좌에서 바로 연금수령을 시작할 수 있어 소득 공백 구간이 없습니다. 아래 표로 국민연금 시작 전까지를 확인하세요.";
    } else if (r.bridgeOk) {
      big.textContent = "55세까지 버팁니다";
      sub.textContent = r.gapYears + "년의 공백 동안 모자라는 돈 " + eok(r.gapSum) + "(현재가치)을 일반 자산으로 채울 수 있습니다. 55세 시점 일반 자산 " + eok(r.balanceAt55 || 0) + ".";
    } else {
      big.textContent = r.firstShortBefore55 + "세에 일반 자산 소진";
      sub.textContent = "55세 전에 일반 자산이 바닥납니다. 공백 구간 부족액의 현재가치 " + eok(r.gapPV) + " 대비 " + eok(Number($("br_liquid").value) || 0) + "이 있어 " + eok(-r.surplusAtStart) + " 모자랍니다.";
    }
    if (r.gapYears > 0) {
      note(notes, "소득 공백을 건너는 데 필요한 일반 자산(현재가치): " + eok(r.gapPV) + " · 지금 " + (r.surplusAtStart >= 0 ? eok(r.surplusAtStart) + " 여유" : eok(-r.surplusAtStart) + " 부족"), r.surplusAtStart < 0);
    }
    if (!r.bridgeOk) note(notes, "55세 전에 연금계좌(IRP·연금저축)를 꺼내면 연금수령이 아닌 중도인출로 보아 세금 불이익(기타소득세 16.5% 등)이 생길 수 있습니다. 재취업 소득을 늘리거나 생활비를 줄이거나 일반 자산을 더 확보하는 방법을 먼저 확인하세요.", true);
    if (r.bridgeOk && !r.lifetimeOk) note(notes, "55세까지는 버티지만 " + r.depletionAge + "세에 일반 자산이 소진됩니다. 연금계좌 수령액을 늘리거나 국민연금 시기·생활비를 조정해 보세요.", true);
    if (r.lifetimeOk) note(notes, "입력한 조건에서는 " + r.input.endAge + "세까지 일반 자산이 남습니다.");
    if (r.monthlyGapAccountPhase > 0.5) note(notes, "연금계좌 수령이 시작된 뒤 국민연금 전까지도 월 평균 " + fmt(r.monthlyGapAccountPhase) + "만원이 모자라 일반 자산에서 충당합니다.", false);

    r.rows.forEach(function (x) {
      var tr = el("tr", x.unfunded > 0 ? "br-short" : "");
      [x.age + "세", PHASE[x.phase], fmt(x.need), fmt(x.work + x.account + x.np), (x.gap >= 0 ? "" : "+") + fmt(Math.abs(x.gap)), fmt(x.balance) + (x.unfunded > 0 ? " ⚠️" : "")].forEach(function (t, i) {
        tr.appendChild(el("td", i === 1 ? "br-phase-" + x.phase : "", t));
      });
      body.appendChild(tr);
    });
  }

  FIELDS.forEach(function (k) { $("br_" + k).addEventListener("input", render); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
