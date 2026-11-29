/* 금융소득(이자·배당) 2,000만원 기준선 관리 도구 — 계산 로직과 화면 연결. 금액 단위: 만원.
 * 단순화: 배당가산(Gross-up)·배당세액공제, 금융소득 중 비과세·분리과세 제외 항목, 소득공제 변경은 반영하지 않습니다.
 * 종합과세 방식(소득세법 비교과세): 금융소득이 2,000만원을 넘으면 아래 두 값 중 큰 세액을 적용합니다.
 *   ① 종합소득 과세표준(금융소득 전액 합산)에 기본세율
 *   ② 2,000만원 × 14% + (금융소득 중 초과분만 합산한 과세표준)에 기본세율
 * 지방소득세 10%를 더합니다(원천징수 14% → 15.4%와 같은 방식). */
(function (global) {
  "use strict";

  var LIMIT = 2000;      // 금융소득 종합과세 기준금액
  var NHIS_LINE = 1000;  // 지역가입자 건보료 소득에 전액 반영되는 기준(이 도구의 모델)
  var SEP_RATE = 0.14;   // 분리과세(원천징수) 소득세율
  var LOCAL = 0.1;       // 지방소득세

  // 과세표준(만원) 구간: [상한, 세율, 누진공제]
  var BRACKETS = [[1400, 0.06, 0], [5000, 0.15, 126], [8800, 0.24, 576], [15000, 0.35, 1544], [30000, 0.38, 1994], [50000, 0.40, 2594], [100000, 0.42, 3594], [Infinity, 0.45, 6594]];

  function n(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }
  function progressive(base) {
    if (base <= 0) return 0;
    for (var i = 0; i < BRACKETS.length; i++) if (base <= BRACKETS[i][0]) return base * BRACKETS[i][1] - BRACKETS[i][2];
    return 0;
  }

  /** 금융소득 F와 다른 종합소득 과세표준(base)에서 금융소득 관련 세금(국세 기준)과 지방세 포함 총액 */
  function financialTax(F, base) {
    F = n(F); base = n(base);
    if (F <= LIMIT) {
      var nat0 = F * SEP_RATE;
      return { national: nat0, total: nat0 * (1 + LOCAL), method: "분리과세(원천징수 14%)", comprehensive: false };
    }
    var t1 = progressive(base + F);                           // ① 금융소득 전액 합산
    var t2 = LIMIT * SEP_RATE + progressive(base + F - LIMIT); // ② 2천만원은 14%, 초과분만 합산
    var natTotal = Math.max(t1, t2);
    var nat = natTotal - progressive(base);                   // 금융소득 때문에 늘어난 세금
    return { national: nat, total: nat * (1 + LOCAL), method: t1 >= t2 ? "종합과세(전액 합산)" : "비교과세(2천만원 14% + 초과분 합산)", comprehensive: true };
  }

  /**
   * @param {{interest:number, dividend:number, otherBase:number}} input 만원. otherBase = 다른 종합소득(근로·연금 등)의 과세표준(공제 후)
   */
  function calcFinancialIncome(input) {
    var interest = n(input.interest), dividend = n(input.dividend), base = n(input.otherBase);
    var F = interest + dividend;
    var t = financialTax(F, base);
    var sepOnly = F * SEP_RATE * (1 + LOCAL);                  // 전부 분리과세라고 가정한 세금
    var room = LIMIT - F;
    // 기준선을 1만원 넘는 순간 금융소득 '전체'가 종합과세 방식으로 계산되어 세금이 한 번에 늘어나는 폭(절벽 효과)
    var cliff = Math.max(0, financialTax(LIMIT + 1, base).total - financialTax(LIMIT, base).total);
    var scenarios = [1000, 1500, 1800, 2000, 2200, 2500, 3000, 4000, 5000].map(function (f) {
      var s = financialTax(f, base);
      return { F: f, tax: s.total, eff: f > 0 ? s.total / f : 0, comprehensive: s.comprehensive };
    });
    var notices = [];
    if (F > LIMIT) {
      notices.push({ level: "warn", text: "금융소득이 2,000만원을 넘어 종합과세 대상입니다. 초과분이 다른 소득과 합산되어 세율이 높아지고, ISA 등 세제혜택 상품 신규 가입이 3년간 제한될 수 있습니다." });
      if (cliff > 0.5) notices.push({ level: "info", text: "기준선(2,000만원)을 1만원만 넘어도 금융소득 전체가 합산 대상으로 계산되는 구간이라 세금이 한 번에 약 " + Math.round(cliff) + "만원 늘어납니다(현재 다른 소득 기준). 기준선 바로 위에 머무는 것이 가장 불리합니다." });
    } else if (F > LIMIT * 0.9) {
      notices.push({ level: "info", text: "기준선(2,000만원)에 근접했습니다. 여유가 " + Math.round(room) + "만원뿐이라 조금만 늘어도 종합과세 대상이 됩니다." });
    }
    if (F > NHIS_LINE) {
      notices.push({ level: "info", text: "금융소득이 1,000만원을 넘으면 지역가입자의 건강보험료 소득에 배당·이자 전액이 반영됩니다(이 도구의 건보 모델 기준). 직장가입자라면 별도 소득월액 보험료 기준을 확인하세요." });
    }
    return {
      total: F, interest: interest, dividend: dividend, limit: LIMIT,
      room: room, over: Math.max(0, -room), usedPct: Math.min(999, (F / LIMIT) * 100),
      tax: t.total, effective: F > 0 ? t.total / F : 0, method: t.method, comprehensive: t.comprehensive,
      sepOnlyTax: sepOnly, extraTax: Math.max(0, t.total - sepOnly), cliff: cliff,
      marginalOnExcess: F > LIMIT ? (t.total - financialTax(LIMIT, base).total) / (F - LIMIT) : null,
      scenarios: scenarios, notices: notices,
    };
  }

  global.SimulatorFinIncome = { calcFinancialIncome: calcFinancialIncome, financialTax: financialTax, progressive: progressive, LIMIT: LIMIT, NHIS_LINE: NHIS_LINE };

  // ----- 화면 연결 (financial-income.html) -----
  if (typeof document === "undefined" || !document.getElementById("fiForm")) return;
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR"); };

  function render() {
    var r = calcFinancialIncome({ interest: $("fiInterest").value, dividend: $("fiDividend").value, otherBase: $("fiBase").value });
    $("fiTotal").textContent = fmt(r.total) + "만원";
    var state = r.over > 0 ? "초과 " + fmt(r.over) + "만원" : "여유 " + fmt(r.room) + "만원";
    $("fiTotalSub").textContent = "금융소득 합계 · 종합과세 기준 2,000만원 대비 " + state;
    $("fiTotal").className = "fi-big " + (r.over > 0 ? "neg" : r.usedPct > 90 ? "warn" : "pos");
    $("fiBar").style.width = Math.min(100, r.usedPct) + "%";
    $("fiBar").className = "fi-bar " + (r.over > 0 ? "neg" : r.usedPct > 90 ? "warn" : "");
    $("fiBarText").textContent = "기준선 사용률 " + r.usedPct.toFixed(0) + "% (건보 반영 기준 1,000만원은 " + (r.total > 1000 ? "초과" : "이내") + ")";
    $("fiTax").textContent = fmt(r.tax) + "만원";
    $("fiTaxSub").textContent = "이자·배당 관련 추정 세금 (실효세율 " + (r.effective * 100).toFixed(1) + "%) · " + r.method;
    $("fiExtra").textContent = r.over > 0
      ? "전부 분리과세(15.4%)일 때보다 약 " + fmt(r.extraTax) + "만원을 더 냅니다. 기준선을 넘는 부분 " + fmt(r.over) + "만원에 실질적으로 붙는 세금은 약 " + (r.marginalOnExcess * 100).toFixed(1) + "%입니다(기준선을 넘는 순간 늘어나는 세금 포함)."
      : "분리과세(15.4%) 구간이라 추가 부담이 없습니다.";
    $("fiRows").innerHTML = r.scenarios.map(function (s) {
      var cur = Math.abs(s.F - r.total) < 1e-9 ? ' class="fi-cur"' : "";
      return "<tr" + cur + "><td>" + fmt(s.F) + "만원</td><td>" + fmt(s.tax) + "만원</td><td>" + (s.eff * 100).toFixed(1) + "%</td><td>" + (s.comprehensive ? "종합과세" : "분리과세") + "</td></tr>";
    }).join("");
    $("fiNotices").innerHTML = r.notices.map(function (x) { return '<div class="fi-note fi-' + x.level + '">' + (x.level === "warn" ? "⚠️ " : "ℹ️ ") + x.text.replace(/</g, "&lt;") + "</div>"; }).join("");
  }
  ["fiInterest", "fiDividend", "fiBase"].forEach(function (id) { $(id).addEventListener("input", render); });
  render();

  // 시뮬레이터 값 불러오기: 마지막 작업 상태에서 특정 나이의 배당소득(명목, 연)을 가져옵니다.
  var E = global.SimulatorEngine;
  var loadBox = $("fiLoad");
  if (E && loadBox) {
    loadBox.hidden = false;
    function merge(base, over) {
      if (over === null || typeof over !== "object" || Array.isArray(over)) return over === undefined ? base : over;
      var out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
      Object.keys(over).forEach(function (k) { out[k] = base && typeof base[k] === "object" && !Array.isArray(base[k]) ? merge(base[k], over[k]) : over[k]; });
      return out;
    }
    var stateFromStorage = function () {
      try {
        var raw = JSON.parse(localStorage.getItem("fi_cif_simulator_last_state_v1") || "null");
        if (raw && raw.state) { if (raw.state.taxConfig) E.migrateTaxConfig(raw.state.taxConfig); return merge(E.createDefaultState(), raw.state); }
      } catch (_) {}
      return null;
    };
    $("fiLoadBtn").addEventListener("click", function () {
      var st = stateFromStorage() || E.createDefaultState();
      var age = Number($("fiAge").value);
      st.meta.valueMode = "nominal";
      var rec = E.runSimulation(JSON.parse(JSON.stringify(st))).yearlyRecords.find(function (x) { return x.age === age; });
      var msg = $("fiLoadMsg");
      if (!rec) { msg.textContent = age + "세는 시뮬레이션 기간 밖입니다."; return; }
      $("fiDividend").value = Math.round(rec.stockDiv * 12 * 100);
      $("fiInterest").value = 0;
      msg.textContent = age + "세 시점 주식 배당 연 " + Math.round(rec.stockDiv * 12 * 100).toLocaleString("ko-KR") + "만원(명목)을 불러왔습니다. 이자소득은 모델에 없어 0으로 두었습니다.";
      render();
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
