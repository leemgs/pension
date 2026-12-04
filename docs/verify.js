/* 교차 검증 표: 대표 입력에 대해 이 도구의 계산값과 손계산(공식을 직접 풀어 적은 값)을 나란히 보여 주고, 공식 모의계산 사이트에서 직접 대조할 수 있게 링크합니다.
 * 손계산 기대값(expected)은 코드가 아니라 산식을 사람이 풀어 적은 상수입니다. 이 표의 "일치"는 '이 도구가 알려진 산식을 그대로 구현했는지'를 뜻하며,
 * 공식 모의계산과의 일치를 보증하지는 않습니다(공식 사이트 값은 방문해서 직접 비교하세요). */
(function (global) {
  "use strict";
  var G = function () { return global; };

  var ROWS = [
    { area: "소득세", title: "기본세율: 과세표준 5,000만원", input: "과세표준 5,000만원", unit: "만원", expected: 624,
      how: "5,000 × 15% − 누진공제 126 = 624", site: ["국세청 홈택스", "https://www.hometax.go.kr"],
      tool: function () { return G().SimulatorSeverance.progressive(5000); } },
    { area: "소득세", title: "연금소득공제: 연금소득 864만원", input: "연금소득 8.64백만원", unit: "백만원", expected: 5.228,
      how: "490 + (864 − 700) × 20% … 단위 백만원: 4.9 + (8.64 − 7.0) × 0.2 = 5.228", site: ["국세청 홈택스", "https://www.hometax.go.kr"],
      tool: function () { return G().SimulatorEngine._internal.calcPensionIncomeDeduction(8.64); } },
    { area: "퇴직소득세", title: "퇴직금 3억원 · 근속 25년", input: "퇴직급여 3억원, 25년", unit: "만원", expected: 1236.875,
      how: "근속공제 5,500 → 환산급여 11,760 → 환산급여공제 6,962 → 과세표준 4,798 → 환산산출세액 593.7 → ×25/12", site: ["국세청 홈택스(퇴직소득세 모의계산)", "https://www.hometax.go.kr"],
      tool: function () { return G().SimulatorSeverance.retirementTax(30000, 25).tax; } },
    { area: "퇴직소득세", title: "퇴직금 2억원 · 근속 20년", input: "퇴직급여 2억원, 20년", unit: "만원", expected: 702.5,
      how: "근속공제 4,000 → 환산급여 9,600 → 환산급여공제 5,950 → 과세표준 3,650 → 환산산출세액 421.5 → ×20/12", site: ["국세청 홈택스(퇴직소득세 모의계산)", "https://www.hometax.go.kr"],
      tool: function () { return G().SimulatorSeverance.retirementTax(20000, 20).tax; } },
    { area: "증여세", title: "성년 자녀에게 1억원(공제 5천만원)", input: "증여 1억원, 신고공제 없음", unit: "만원", expected: 500,
      how: "(10,000 − 5,000) × 10% = 500", site: ["국세청 홈택스(증여세 모의계산)", "https://www.hometax.go.kr"],
      tool: function () { return G().SimulatorGift.giftOne({ amount: 10000, relation: "adult" }).tax; } },
    { area: "증여세", title: "결혼 증여 1.5억원(혼인 공제 1억 적용)", input: "증여 1.5억원, 혼인 공제", unit: "만원", expected: 0,
      how: "공제 5,000 + 혼인 10,000 = 15,000 → 과세표준 0", site: ["국세청 홈택스(증여세 모의계산)", "https://www.hometax.go.kr"],
      tool: function () { return G().SimulatorGift.giftOne({ amount: 15000, relation: "adult", marriage: true }).tax; } },
    { area: "대출", title: "원리금균등: 1.5억원 · 연 4.5% · 10년", input: "잔액 150백만원, 4.5%, 10년", unit: "백만원(월)", expected: 1.5545761,
      how: "월 상환액 = 150 × r ÷ (1 − (1+r)^−120), r = 0.045/12", site: ["금융감독원 금융계산기", "https://fine.fss.or.kr"],
      tool: function () { return G().SimulatorDebt.loanPlan({ balance: 150, ratePct: 4.5, years: 10 }).monthlyFirst; } },
    { area: "건강보험", title: "재산 보험료: 시세 8.5억·공시 69%", input: "주택 8.5억원(공시비율 69%)", unit: "만원(월)", expected: 13.4726,
      how: "공시가 5.865억 × 60% = 3.519억 − 1억 = 2.519억 → 점수 637 × 211.5원 = 134,726원", site: ["국민건강보험공단 보험료 모의계산", "https://www.nhis.or.kr"],
      tool: function () { return G().SimulatorEngine._internal.calcNhisPropertyMonthly(850, 69, 211.5) * 100; } },
    { area: "건강보험", title: "임의계속 보험료(본인 50%): 평균 보수월액 500만원", input: "보수월액 500만원", unit: "만원(월)", expected: 20.3369,
      how: "500 × 7.19% × 50% = 17.975 → × (1 + 13.14%) = 20.337", site: ["국민건강보험공단 보험료 모의계산", "https://www.nhis.or.kr"],
      tool: function () { return G().SimulatorNhis.calcNhis({ retireMonth: 3, monthlySalary: 500 }).optMonthly50; } },
    { area: "기초연금", title: "소득인정액: 국민연금 130 + 재산(2억·금융 5천)", input: "월 국민연금 130만원, 부동산 2억원, 금융 5천만원, 대도시", unit: "만원(월)", expected: 161.6667,
      how: "130 + (20,000 − 13,500 + (5,000 − 2,000)) × 4% ÷ 12 = 161.67", site: ["복지로 기초연금 모의계산", "https://www.bokjiro.go.kr"],
      tool: function () { return G().SimulatorBasicPension.judge({ household: "single", earnedMonthly: 0, npMonthly: 130, otherMonthly: 0, realEstate: 20000, financial: 5000, debt: 0, region: "metro" }).recognized; } },
    { area: "실업급여", title: "구직급여: 2026년 이직 · 월 임금 500만원 · 50세 이상 · 피보험 25년", input: "평균 월 임금 500만원", unit: "백만원(총액)", expected: 18.387,
      how: "일액 500×12÷365×60% = 98,630원 → 상한 68,100원 적용 × 270일", site: ["고용24 실업급여 모의계산", "https://www.work24.go.kr"],
      tool: function () { return G().SimulatorEngine._internal.planUnemployment({ enabled: true, startAge: 55, startMonth: 1, monthlyAvgWage: 5, insuredYears: 25, eligible: true, reemployMonths: 0 }, 55, 2026).total; } },
    { area: "국민연금", title: "추가 납부: 월 300만원 × 5년 (근사식)", input: "기준소득월액 300만원, 5년", unit: "백만원(월 연금 증가)", expected: 0.16645,
      how: "0.01075 × (3.193511 + 3) ÷ 2 = 0.03329 → × 5 = 0.16645 — 근사식이므로 공단 모의계산과 차이가 날 수 있음", site: ["국민연금공단 내 연금 알아보기", "https://www.nps.or.kr"],
      tool: function () { return G().SimulatorNpExtend.calcExtra({ currentYears: 25, currentMonthlyPension: 1.3, extraYears: 5, monthlyIncome: 3, startAge: 65 }).delta; } },
  ];

  function evaluate() {
    return ROWS.map(function (r) {
      var v = null, err = null;
      try { v = r.tool(); } catch (e) { err = e.message; }
      var tol = Math.max(1e-6, Math.abs(r.expected) * 1e-4);
      return { area: r.area, title: r.title, input: r.input, unit: r.unit, expected: r.expected, value: v, ok: v !== null && Math.abs(v - r.expected) <= tol, error: err, how: r.how, site: r.site };
    });
  }

  global.SimulatorVerify = { rows: ROWS, evaluate: evaluate };

  if (typeof document === "undefined") return;
  var body = document.getElementById("vfBody");
  if (!body) return;
  var res = evaluate();
  var fmt = function (v) { return v === null ? "-" : (Math.abs(v) >= 100 ? Math.round(v * 100) / 100 : Math.round(v * 10000) / 10000).toLocaleString("ko-KR"); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var okCount = 0;
  res.forEach(function (r) {
    if (r.ok) okCount++;
    var tr = el("tr", r.ok ? "" : "br-short");
    tr.appendChild(el("td", "", r.area));
    var t1 = el("td"); t1.appendChild(el("strong", null, r.title)); t1.appendChild(el("div", "hint", r.input)); tr.appendChild(t1);
    tr.appendChild(el("td", "", fmt(r.expected) + " " + r.unit));
    tr.appendChild(el("td", "", fmt(r.value) + " " + r.unit));
    tr.appendChild(el("td", "", r.ok ? "✅ 일치" : "⚠️ 불일치" + (r.error ? " (" + r.error + ")" : "")));
    var t2 = el("td"); t2.appendChild(el("div", "hint", r.how));
    var a = el("a", null, r.site[0] + " ↗"); a.href = r.site[1]; a.target = "_blank"; a.rel = "noopener"; t2.appendChild(a);
    tr.appendChild(t2);
    body.appendChild(tr);
  });
  var sum = document.getElementById("vfSummary");
  if (sum) { sum.textContent = res.length + "개 중 " + okCount + "개가 손계산과 일치합니다."; sum.className = "fi-big " + (okCount === res.length ? "pos" : "neg"); }
})(typeof window !== "undefined" ? window : globalThis);
