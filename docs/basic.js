/* 기초연금 모의판정 — 65세 이후 기초연금을 받을 수 있는지(소득인정액 ≤ 선정기준액)와 예상 지급액을 계산합니다. 금액 단위: 만원(월 기준).
 * 근거(2026년): 선정기준액 단독 월 247만원·부부 월 395.2만원, 기준연금액(최대) 월 349,700원, 근로소득 116만원 공제 후 30% 추가 공제(보도·고시 기준).
 * 확인하지 못해 사용자가 바꿀 수 있게 둔 값: 지역별 기본재산액(기본 값은 2025년 대도시 1억 3,500만원 등), 금융재산 공제 2,000만원, 재산의 월 소득환산율(연 4%).
 * 단순화: 일반재산·금융재산·부채를 한 번에 합산하고, 고급 자동차·회원권, 무료임차 등 별도 항목, 가구원 수에 따른 세부 규정은 반영하지 않습니다.
 * 국민연금 연계감액은 국민연금 월 수급액이 기준연금액의 150%를 넘을 때 '감액 가능'으로 표시만 하며 정확한 감액액은 계산하지 않습니다(최소 기준연금액의 50% 지급). 부부가 모두 받으면 각각 20% 감액을 적용합니다. */
(function (global) {
  "use strict";

  var YEAR = 2026;
  var LIMIT = { single: 247, couple: 395.2 };   // 선정기준액(만원/월)
  var BASE_PENSION = 34.97;                     // 기준연금액(만원/월, 349,700원)
  var EARNED_DEDUCT = 116;                      // 근로소득 기본공제(만원/월)
  var EARNED_KEEP = 0.7;                        // 공제 후 추가로 30% 공제 → 70% 반영
  var LINK_CUT_LINE = BASE_PENSION * 1.5;       // 연계감액 검토 기준(국민연금 월 수급액, 만원)
  var COUPLE_CUT = 0.2;                         // 부부 동시 수급 감액률
  var BASE_ASSET = { metro: 13500, city: 8500, rural: 7250 }; // 기본재산액(만원). 2025년 값, 2026년 값 확인 필요
  var FIN_DEDUCT = 2000;                        // 금융재산 공제(만원)

  function n(v, d, lo, hi) { v = Number(v); if (!isFinite(v)) v = d; if (lo !== undefined && v < lo) v = lo; if (hi !== undefined && v > hi) v = hi; return v; }

  /**
   * @param {{household:'single'|'couple', bothReceive?:boolean, earnedMonthly:number, npMonthly:number, otherMonthly:number,
   *   realEstate:number, financial:number, debt:number, region:'metro'|'city'|'rural', baseAsset?:number, convRatePct?:number}} raw 금액은 만원
   */
  function judge(raw) {
    raw = raw || {};
    var couple = raw.household === "couple";
    var limit = couple ? LIMIT.couple : LIMIT.single;
    var earned = n(raw.earnedMonthly, 0, 0), np = n(raw.npMonthly, 0, 0), other = n(raw.otherMonthly, 0, 0);
    var estate = n(raw.realEstate, 0, 0), fin = n(raw.financial, 0, 0), debt = n(raw.debt, 0, 0);
    var baseAsset = raw.baseAsset !== undefined && raw.baseAsset !== "" ? n(raw.baseAsset, 0, 0) : BASE_ASSET[raw.region] !== undefined ? BASE_ASSET[raw.region] : BASE_ASSET.metro;
    var conv = n(raw.convRatePct, 4, 0, 20) / 100 / 12;

    var earnedEval = Math.max(0, earned - EARNED_DEDUCT) * EARNED_KEEP;
    var incomeEval = earnedEval + np + other;                           // 소득평가액(월)
    var finNet = Math.max(0, fin - FIN_DEDUCT);
    var assetNet = Math.max(0, estate - baseAsset + finNet - debt);     // 공제·부채 반영 재산
    var assetIncome = assetNet * conv;                                  // 재산의 월 소득환산액
    var recognized = incomeEval + assetIncome;                          // 소득인정액(월)
    var eligible = recognized <= limit;

    var each = BASE_PENSION;
    var notes = [];
    if (couple && raw.bothReceive !== false) { each = BASE_PENSION * (1 - COUPLE_CUT); notes.push("부부가 모두 받으면 각각 20% 감액됩니다."); }
    var linkRisk = np > LINK_CUT_LINE;
    var minEach = each * 0.5;
    if (linkRisk) notes.push("국민연금 월 수급액이 " + LINK_CUT_LINE.toFixed(1) + "만원(기준연금액의 150%)을 넘어 연계감액 대상일 수 있습니다. 최소 기준연금액의 50%는 지급됩니다. 정확한 감액은 국민연금공단·복지로에서 확인하세요.");
    return {
      year: YEAR, household: couple ? "couple" : "single", limit: limit,
      earnedEval: earnedEval, incomeEval: incomeEval, assetNet: assetNet, assetIncome: assetIncome, recognized: recognized,
      margin: limit - recognized, eligible: eligible, baseAsset: baseAsset,
      monthlyMax: eligible ? each : 0,                   // 연계감액 전 최대액(1인)
      monthlyMin: eligible ? (linkRisk ? minEach : each) : 0,
      linkRisk: linkRisk, perPerson: each, notes: notes,
      // 소득인정액을 줄이는 효과(민감도, 월 만원): 금융재산 1,000만원·부동산 1억원 감소, 월 소득 10만원 감소
      sens: {
        fin1000: finNet > 0 ? Math.min(1000, finNet) * conv : 0,
        estate10000: assetNet > 0 ? Math.min(10000, assetNet) * conv : 0,
        income10: Math.min(10, incomeEval),
      },
    };
  }

  /**
   * 현재 시뮬레이션 설정으로 기초연금 수급 시점(bp.startAge)의 소득·재산을 읽어 모의판정합니다. 금액은 현재가치 기준입니다.
   * 기초연금 자체는 끈 상태로 계산하고, 배우자 모드가 켜져 있으면 부부가구(부부 모두 수급)로 판정합니다.
   * @returns {{res:object, age:number}|null} 시작 나이가 시뮬레이션 기간 밖이면 null
   */
  function estimateFromState(E, state, startAge) {
    var st = JSON.parse(JSON.stringify(state));
    st.meta.valueMode = "real";
    st.basicPension = Object.assign({}, st.basicPension, { enabled: false });
    var sim = E.runSimulation(st, { lite: true });
    var rec = null;
    for (var i = 0; i < sim.yearlyRecords.length; i++) if (sim.yearlyRecords[i].age === Number(startAge)) { rec = sim.yearlyRecords[i]; break; }
    if (!rec) return null;
    var hs = st.assets.housing;
    var spouseOn = !!(st.spouse && st.spouse.enabled);
    var res = judge({
      household: spouseOn ? "couple" : "single",
      bothReceive: spouseOn,
      earnedMonthly: rec.salary * 100,
      npMonthly: (rec.np + (rec.spouse ? rec.spouse.np : 0)) * 100,
      otherMonthly: (rec.dc + rec.irp + rec.ps + rec.priv + rec.stockDiv) * 100,
      realEstate: hs && hs.enabled ? Number(hs.currentMarketPrice) * (Number(hs.officialPriceRatio) / 100) * 100 : 0,
      financial: rec.balances.financialTotal * 100,
      debt: 0,
      region: "metro",
    });
    return { res: res, age: rec.age };
  }

  global.SimulatorBasicPension = { estimateFromState: estimateFromState, judge: judge, YEAR: YEAR, LIMIT: LIMIT, BASE_PENSION: BASE_PENSION, LINK_CUT_LINE: LINK_CUT_LINE, BASE_ASSET: BASE_ASSET };

  // ---------------- 화면 ----------------
  if (typeof document === "undefined") return;
  var $ = function (id) { return document.getElementById(id); };
  if (!$("bpForm")) return;
  var f1 = function (v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR"); };
  var FIELDS = ["household", "bothReceive", "region", "baseAsset", "earnedMonthly", "npMonthly", "otherMonthly", "realEstate", "financial", "debt", "convRatePct"];
  function read() {
    var o = {};
    FIELDS.forEach(function (k) { var e = $("bp_" + k); o[k] = e.type === "checkbox" ? e.checked : e.value; });
    return o;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function render() {
    var o = read();
    $("bpBothWrap").hidden = o.household !== "couple";
    if (document.activeElement !== $("bp_baseAsset")) $("bp_baseAsset").placeholder = "비우면 " + f1(BASE_ASSET[o.region] || 0) + "만원";
    var r = judge(o);
    var big = $("bpBig"), sub = $("bpBigSub"), notes = $("bpNotes");
    notes.textContent = "";
    function note(t, warn) { notes.appendChild(el("div", "fi-note" + (warn ? " fi-warn" : ""), t)); }
    big.className = "fi-big " + (r.eligible ? "pos" : "neg");
    if (r.eligible) {
      big.textContent = "수급 가능성이 높습니다";
      var amt = r.monthlyMin === r.monthlyMax ? "월 약 " + f1(r.monthlyMax * 10000) + "원" : "월 약 " + f1(r.monthlyMin * 10000) + "~" + f1(r.monthlyMax * 10000) + "원";
      sub.textContent = "소득인정액 월 " + f1(r.recognized) + "만원이 선정기준액 " + f1(r.limit) + "만원보다 " + f1(r.margin) + "만원 낮습니다. 예상 지급액(1인) " + amt + ".";
    } else {
      big.textContent = "선정기준액을 넘습니다";
      sub.textContent = "소득인정액 월 " + f1(r.recognized) + "만원이 선정기준액 " + f1(r.limit) + "만원보다 " + f1(-r.margin) + "만원 많습니다.";
    }
    note("소득평가액 월 " + f1(r.incomeEval) + "만원(근로소득은 116만원 공제 후 70% 반영) + 재산의 소득환산액 월 " + f1(r.assetIncome) + "만원(재산 " + f1(r.assetNet) + "만원 × 연 " + (Number(o.convRatePct) || 4) + "% ÷ 12) = 소득인정액 월 " + f1(r.recognized) + "만원.");
    r.notes.forEach(function (t) { note(t, true); });
    if (!r.eligible || r.margin < 20) {
      note("소득인정액을 월 1만원 줄이는 데 필요한 변화(참고): 금융재산 약 " + f1(1 / (Number(o.convRatePct || 4) / 100 / 12)) + "만원 감소 또는 같은 규모의 재산 감소. 월 소득 10만원이 줄면 소득인정액이 약 " + f1(r.sens.income10) + "만원 줄어듭니다.");
    }
    note("이 결과는 시뮬레이터 계산에 자동 반영되지 않습니다. 수급 가능성이 높으면 65세 이후 생활비 목표에서 예상 지급액만큼 부담이 줄어든다고 생각해 비교해 보세요.");
  }
  FIELDS.forEach(function (k) { var e = $("bp_" + k); e.addEventListener("input", render); e.addEventListener("change", render); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
