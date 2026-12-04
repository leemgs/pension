/* 연도별 보험료율·기준값 (단위: %, 원, 백만원). nhisMinMonthly는 월 최저 건강보험료(원, 지역가입자 하한),
 * nhisCapMonthly는 직장 보수월액보험료 월 상한(원). 구직급여 1일 상·하한은 아래 UB 표(이직 연도 기준)에 있습니다.
 * 확인 방법: 국민건강보험공단·보건복지부·국민연금공단 발표를 보도자료와 검색으로 대조했습니다.
 * 소득세 세율·공제 구간(2023년 이후 동일)은 engine.js에 있고, 여기에는 매년 바뀌는 값만 둡니다.
 * 확정 고시는 반드시 공식 사이트에서 다시 확인하세요. checked는 마지막 대조 시점입니다. */
(function (global) {
  "use strict";
  var YEARS = {
    2024: { nhisRate: 7.09, ltciRateOfNhis: 12.95, nhisPointValue: 208.4, npEmployeeRate: 4.5, npMonthlyCap: 6.17, nhisMinMonthly: 19780, nhisCapMonthly: 8481420,
      note: "건보료율 7.09%, 장기요양 12.95%, 재산 점수당 208.4원, 최저보험료 19,780원, 국민연금 근로자 4.5%(기준소득월액 상한 617만원)" },
    2025: { nhisRate: 7.09, ltciRateOfNhis: 12.95, nhisPointValue: 208.4, npEmployeeRate: 4.5, npMonthlyCap: 6.37, nhisMinMonthly: 19780, nhisCapMonthly: 9008340,
      note: "건보료율 7.09%, 장기요양 12.95%, 재산 점수당 208.4원, 최저보험료 19,780원, 국민연금 근로자 4.5%(상한 637만원, 2025.7~)" },
    2026: { nhisRate: 7.19, ltciRateOfNhis: 13.14, nhisPointValue: 211.5, npEmployeeRate: 4.75, npMonthlyCap: 6.59, nhisMinMonthly: 20160, nhisCapMonthly: 9183480,
      note: "건보료율 7.19%, 장기요양 13.14%(소득 대비 0.9448%), 재산 점수당 211.5원, 최저보험료 20,160원, 국민연금 근로자 4.75%(보험료율 9.5%, 상한 659만원, 2026.7~)" },
    2027: { nhisRate: 7.19, ltciRateOfNhis: 13.9, nhisPointValue: 211.5, npEmployeeRate: 5.0, npMonthlyCap: 6.59, nhisMinMonthly: 20160, nhisCapMonthly: 9183480, partial: true,
      assumed: ["nhisMinMonthly", "nhisCapMonthly", "npMonthlyCap"], // 발표 전이라 2026년 값을 가정한 항목(그래프 점선)
      note: "건보료율 7.19%·점수당 211.5원 동결 보도, 장기요양 13.90%(소득 대비 0.9994%, 2026.10.30 장기요양위원회 의결), 국민연금 보험료율 10%(근로자 5.0%)는 법정 인상 일정. 최저보험료·건보 상한·연금 상한은 2026년 값을 가정(미확정)" },
  };
  /* 구직급여(실업급여) 1일 상·하한(원). 이직일이 속한 연도의 값이 적용됩니다.
   * 하한 = 그해 최저임금 × 8시간 × 80%. 상한은 고용보험법 시행령으로 정합니다. */
  var UB = {
    2024: { upper: 66000, lower: 63104, note: "상한 66,000원, 하한 63,104원(최저임금 9,860원)" },
    2025: { upper: 66000, lower: 64192, note: "상한 66,000원, 하한 64,192원(최저임금 10,030원)" },
    2026: { upper: 68100, lower: 66048, note: "상한 68,100원, 하한 66,048원(최저임금 10,320원)" },
    2027: { upper: 68480, lower: 68480, partial: true, assumed: ["upper"],
      note: "하한 68,480원(2027 최저임금 10,700원 고시 기준 계산). 상한은 미확정: 현행 상한(68,100원)이 하한보다 낮아 모두 하한을 받는 것으로 가정. 정부 개편안(상한=하한×103%, 주 6일 지급)은 법 개정 전이라 미반영" },
  };
  var LATEST = 2026; // 기본 적용 연도
  var CHECKED = "2026-12-04"; // 마지막으로 공식 발표와 대조한 날(값을 고칠 때 함께 바꾸세요)

  /** 기준값이 오래됐는지 점검합니다. level: ok | warn | error.
   *  error: 올해 값이 표에 없거나, 마지막 대조 후 12개월이 지남 → 테스트(CI)가 실패합니다.
   *  warn : 올해가 기본 적용 연도보다 늦음, 올해 값이 일부 미확정, 대조 후 6개월 경과, 12월인데 내년 값 없음. */
  function staleness(now) {
    var d = now && typeof now.getFullYear === "function" ? now : new Date();
    var y = d.getFullYear();
    var out = { level: "ok", year: y, latest: LATEST, checked: CHECKED, messages: [] };
    var bump = function (lv, m) { out.messages.push(m); if (lv === "error" || out.level === "ok") out.level = lv === "error" ? "error" : (out.level === "error" ? "error" : "warn"); };
    var c = CHECKED.split("-").map(Number);
    var months = (y - c[0]) * 12 + (d.getMonth() + 1 - c[1]) - (d.getDate() < c[2] ? 1 : 0);
    if (!YEARS[y]) bump("error", y + "년 보험료율 기준값이 아직 없습니다. 계산은 " + LATEST + "년 기준입니다.");
    else if (y > LATEST) bump("warn", "지금은 " + y + "년인데 기본값은 " + LATEST + "년 기준입니다. " + y + "년 값" + (YEARS[y].partial ? "은 일부 미확정입니다" : "을 확인해 기본값을 바꿔야 합니다") + ".");
    else if (YEARS[y].partial) bump("warn", y + "년 기준값 중 일부가 아직 미확정입니다.");
    if (months >= 12) bump("error", "기준값을 마지막으로 확인한 지 " + months + "개월이 지났습니다(" + CHECKED + ").");
    else if (months >= 6) bump("warn", "기준값을 마지막으로 확인한 지 " + months + "개월이 지났습니다(" + CHECKED + ").");
    if (d.getMonth() === 11 && !YEARS[y + 1]) bump("warn", (y + 1) + "년 기준값을 준비할 때입니다.");
    return out;
  }
  global.SimulatorTaxRates = {
    years: YEARS,
    latest: LATEST,
    checked: CHECKED,
    staleness: staleness,
    list: function () { return Object.keys(YEARS).map(Number).sort(function (a, b) { return b - a; }); },
    /** 해당 연도의 값(복사본). 없으면 null. */
    get: function (y) {
      var r = YEARS[y];
      if (!r) return null;
      return { nhisRate: r.nhisRate, ltciRateOfNhis: r.ltciRateOfNhis, nhisPointValue: r.nhisPointValue, npEmployeeRate: r.npEmployeeRate, npMonthlyCap: r.npMonthlyCap, nhisMinMonthly: r.nhisMinMonthly, nhisCapMonthly: r.nhisCapMonthly };
    },
    note: function (y) { return YEARS[y] ? YEARS[y].note : ""; },
    isPartial: function (y) { return !!(YEARS[y] && YEARS[y].partial); },
    /** 해당 연도 값 중 발표 전이라 가정한 항목인지(그래프에서 점선으로 표시) */
    isAssumed: function (y, key) { var r = YEARS[y] || {}; var u = UB[y] || {}; return (r.assumed || []).indexOf(key) >= 0 || (key === "ubUpper" && (u.assumed || []).indexOf("upper") >= 0); },
    /** 과거(2024·2025) 저장본의 기본 요율. rateYear가 없던 상태를 그대로 재현하는 데 사용합니다. */
    legacy: { nhisRate: 7.09, ltciRateOfNhis: 12.95, nhisPointValue: 208.4, npEmployeeRate: 4.5, npMonthlyCap: 6.17, nhisMinMonthly: 19780 },
    /** 월 최저 건강보험료(백만원). 값이 없는 저장본은 기준 연도 값, 그것도 없으면 과거 기본값(19,780원)을 씁니다. */
    minPremium: function (tc) {
      var won = tc && tc.nhisMinMonthly;
      if (!won && tc && YEARS[tc.rateYear]) won = YEARS[tc.rateYear].nhisMinMonthly;
      return (won || 19780) / 1e6;
    },
    /** 직장 보수월액보험료 월 상한(백만원). 기준 연도 값, 없으면 최신 연도 값. */
    capPremium: function (tc) {
      var y = tc && YEARS[tc.rateYear] ? tc.rateYear : LATEST;
      return YEARS[y].nhisCapMonthly / 1e6;
    },
    ubYears: UB,
    /** 구직급여 1일 상·하한(백만원). 표에 없는 연도는 가장 가까운 연도 값을 씁니다. */
    unemployment: function (year) {
      var ys = Object.keys(UB).map(Number).sort(function (a, b) { return a - b; });
      var y = Number(year);
      if (!isFinite(y)) y = LATEST;
      y = Math.max(ys[0], Math.min(ys[ys.length - 1], Math.round(y)));
      var r = UB[y];
      return { year: y, upper: r.upper / 1e6, lower: r.lower / 1e6, partial: !!r.partial, note: r.note };
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
