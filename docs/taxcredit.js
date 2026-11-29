/* 연금계좌(연금저축·IRP) 세액공제 계산기 — 계산 로직과 화면 연결.
 * 금액 단위: 만원. 소득세법 기준(작성 시점): 연금저축 공제대상 연 600만원, 연금저축+IRP 합산 900만원,
 * 공제율 16.5%(총급여 5,500만원 이하 또는 종합소득금액 4,500만원 이하) / 13.2%(초과, 지방소득세 포함),
 * ISA 만기 자금을 연금계좌로 이전하면 이전액의 10%(최대 300만원)를 추가 세액공제(가이드 기준 — 확정 법령 확인 필요).
 * 고소득자(종합소득 1억원 초과 등)의 한도 축소 여부는 반영하지 않습니다. */
(function (global) {
  "use strict";

  var PS_CAP = 600;          // 연금저축 세액공제 대상 한도
  var TOTAL_CAP = 900;       // 연금저축 + IRP 합산 세액공제 대상 한도
  var PAY_CAP = 1800;        // 연금계좌 연 납입 한도(세액공제 여부와 무관)
  var ISA_RATE = 0.1, ISA_CAP = 300;
  var RATE_LOW = 0.165, RATE_HIGH = 0.132;
  var THRESHOLD = { salary: 5500, comprehensive: 4500 };

  function n(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }
  function round1(v) { return Math.round(v * 10) / 10; }

  /**
   * @param {{salary:number, incomeType?:'salary'|'comprehensive', ps:number, irp:number, isaTransfer?:number, taxLiability?:number|null}} input 모든 금액 만원
   *   salary: 근로소득자는 총급여, 종합소득자는 종합소득금액. taxLiability: 산출세액(입력하면 공제가 이를 넘지 못함)
   */
  function calcPensionCredit(input) {
    var type = input.incomeType === "comprehensive" ? "comprehensive" : "salary";
    var salary = n(input.salary), ps = n(input.ps), irp = n(input.irp), isaIn = n(input.isaTransfer);
    var rate = salary <= THRESHOLD[type] ? RATE_LOW : RATE_HIGH;

    var psEligible = Math.min(ps, PS_CAP);
    var irpEligible = Math.min(irp, Math.max(0, TOTAL_CAP - psEligible));
    var eligible = psEligible + irpEligible;
    var baseCredit = eligible * rate;
    var isaCredit = Math.min(isaIn * ISA_RATE, ISA_CAP);
    var total = baseCredit + isaCredit;

    var hasLiability = input.taxLiability !== null && input.taxLiability !== undefined && input.taxLiability !== "" && isFinite(Number(input.taxLiability));
    var liability = hasLiability ? n(input.taxLiability) : null;
    var applied = hasLiability ? Math.min(total, liability) : total;
    var wasted = total - applied;

    var paid = ps + irp;
    var notices = [];
    if (paid > PAY_CAP) notices.push({ level: "warn", text: "연금계좌 납입한도(연 1,800만원)를 넘었습니다. 초과분은 납입할 수 없거나 연금계좌로 인정되지 않을 수 있습니다." });
    if (ps > PS_CAP) notices.push({ level: "info", text: "연금저축은 600만원까지만 세액공제 대상입니다. 초과분은 IRP 공제 한도(합산 900만원)를 채우는 데만 쓰이고, 그 이상은 과세이연 효과만 있습니다." });
    if (paid > TOTAL_CAP && eligible >= TOTAL_CAP) notices.push({ level: "info", text: "합산 900만원을 넘는 납입분은 세액공제를 받지 못합니다(과세이연 효과는 있습니다)." });
    if (hasLiability && wasted > 0.05) notices.push({ level: "warn", text: "세액공제는 산출세액을 한도로 하며 환급되지 않습니다. 입력한 산출세액보다 큰 공제액(" + round1(wasted) + "만원)은 받을 수 없습니다." });
    if (salary > 0 && salary <= THRESHOLD[type]) notices.push({ level: "info", text: "공제율 16.5%(지방소득세 포함) 구간입니다." });
    var room = Math.max(0, TOTAL_CAP - eligible);

    return {
      rate: rate,
      incomeType: type,
      psEligible: psEligible, irpEligible: irpEligible, eligible: eligible,
      baseCredit: baseCredit, isaCredit: isaCredit, total: total,
      applied: applied, wasted: wasted,
      paid: paid, effectiveRate: paid + isaIn > 0 ? applied / (paid + isaIn) : 0,
      roomToCap: room, extraCreditIfFilled: room * rate,
      cumulative: [5, 10, 20, 30].map(function (y) { return { years: y, amount: applied * y }; }),
      notices: notices,
    };
  }

  global.SimulatorTaxCredit = { calcPensionCredit: calcPensionCredit, PS_CAP: PS_CAP, TOTAL_CAP: TOTAL_CAP, PAY_CAP: PAY_CAP };

  // ----- 화면 연결 (tax-credit.html) -----
  if (typeof document === "undefined" || !document.getElementById("tcForm")) return;
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (v) { return Math.round(v * 10) / 10 === Math.round(v) ? Math.round(v).toLocaleString("ko-KR") : (Math.round(v * 10) / 10).toLocaleString("ko-KR"); };

  function render() {
    var liabilityRaw = $("tcLiability").value.trim();
    var r = calcPensionCredit({
      salary: $("tcSalary").value, incomeType: $("tcType").value, ps: $("tcPs").value, irp: $("tcIrp").value,
      isaTransfer: $("tcIsa").value, taxLiability: liabilityRaw === "" ? null : liabilityRaw,
    });
    $("tcTotal").textContent = fmt(r.applied) + "만원";
    $("tcTotalSub").textContent = "연간 세액공제(환급) 예상액 · 납입 대비 " + (r.effectiveRate * 100).toFixed(1) + "%";
    $("tcRateText").textContent = (r.rate * 100).toFixed(1) + "%";
    $("tcRows").innerHTML =
      "<tr><td>연금저축 공제 대상</td><td>" + fmt(r.psEligible) + "만원</td><td>" + fmt(r.psEligible * r.rate) + "만원</td></tr>" +
      "<tr><td>IRP 공제 대상</td><td>" + fmt(r.irpEligible) + "만원</td><td>" + fmt(r.irpEligible * r.rate) + "만원</td></tr>" +
      "<tr class=\"tc-sub\"><td>소계 (합산 한도 " + TOTAL_CAP + "만원)</td><td>" + fmt(r.eligible) + "만원</td><td>" + fmt(r.baseCredit) + "만원</td></tr>" +
      "<tr><td>ISA 만기 연금계좌 이전 추가 공제</td><td>" + fmt(n($("tcIsa").value)) + "만원 이전</td><td>" + fmt(r.isaCredit) + "만원</td></tr>" +
      "<tr class=\"tc-total\"><td>합계</td><td></td><td>" + fmt(r.total) + "만원</td></tr>";
    var pct = Math.min(100, (r.eligible / TOTAL_CAP) * 100);
    $("tcBar").style.width = pct + "%";
    $("tcBarText").textContent = "세액공제 한도 사용 " + fmt(r.eligible) + " / " + TOTAL_CAP + "만원";
    $("tcRoom").textContent = r.roomToCap > 0
      ? "한도까지 " + fmt(r.roomToCap) + "만원을 더 납입하면 약 " + fmt(r.extraCreditIfFilled) + "만원을 더 돌려받습니다."
      : "세액공제 한도를 모두 채웠습니다.";
    $("tcCum").innerHTML = r.cumulative.map(function (c) { return "<tr><td>" + c.years + "년</td><td>" + fmt(c.amount) + "만원</td></tr>"; }).join("");
    $("tcNotices").innerHTML = r.notices.map(function (x) { return '<div class="tc-note tc-' + x.level + '">' + (x.level === "warn" ? "⚠️ " : "ℹ️ ") + x.text.replace(/</g, "&lt;") + "</div>"; }).join("");
  }
  ["tcSalary", "tcType", "tcPs", "tcIrp", "tcIsa", "tcLiability"].forEach(function (id) {
    $(id).addEventListener("input", render);
    $(id).addEventListener("change", render);
  });
  render();
})(typeof window !== "undefined" ? window : globalThis);
