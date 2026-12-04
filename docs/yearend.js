/* 연말 점검 — 12월 31일 전에 챙길 것을 한 화면에 모읍니다. 금액 단위: 만원.
 * 계산은 기존 모듈을 그대로 씁니다: 세액공제(taxcredit.js), 금융소득(fincome.js), 연도별 기준값(taxrates.js).
 *  1) 연금저축·IRP 세액공제: 남은 공제 한도와 더 넣으면 늘어나는 환급액
 *  2) ISA 만기 자금 연금계좌 이전: 60일 기한, 이전액 10%(최대 300만원) 추가 세액공제
 *  3) 금융소득 2,000만원 종합과세 기준까지 남은 금액
 *  4) 사적연금(연금저축·IRP 연금) 1,500만원 분리과세 기준까지 남은 금액
 *  5) 내년부터 달라지는 기준값(taxrates.js)
 * 단순화: 다른 공제와의 상호작용, 고소득자 한도 축소, 금융회사별 마감 시간은 반영하지 않습니다. */
(function (global) {
  "use strict";

  var PRIVATE_LIMIT = 1500;   // 사적연금 분리과세(저율) 기준
  var ISA_DAYS = 60;          // ISA 만기 후 연금계좌 이전 기한(일)
  var ISA_RATE = 0.1, ISA_CAP = 300;
  var DAY = 86400000;

  function n(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function atNoon(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12); }
  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "").trim());
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    return d.getMonth() === Number(m[2]) - 1 ? d : null;
  }
  function daysBetween(a, b) { return Math.round((atNoon(b) - atNoon(a)) / DAY); }
  /** 12월의 마지막 평일(토·일 제외). 공휴일·금융회사 휴무는 따로 확인해야 합니다. */
  function lastWeekday(year) {
    var d = new Date(year, 11, 31, 12);
    while (d.getDay() === 0 || d.getDay() === 6) d = new Date(d.getTime() - DAY);
    return d;
  }

  /**
   * @param {object} input 만원. incomeType('salary'|'comprehensive'), salary, ps, irp,
   *   isaMaturity('YYYY-MM-DD' 또는 ''), isaAmount, isaTransfer, interest, dividend, finExpected, otherBase, privatePension
   * @param {Date} [today]
   */
  function plan(input, today) {
    var TC = global.SimulatorTaxCredit, FI = global.SimulatorFinIncome, TR = global.SimulatorTaxRates;
    var now = today && typeof today.getFullYear === "function" ? atNoon(today) : atNoon(new Date());
    var year = now.getFullYear();
    var yearEnd = new Date(year, 11, 31, 12);
    var lastBiz = lastWeekday(year);
    var out = { year: year, today: ymd(now), daysLeft: daysBetween(now, yearEnd), lastBizDay: ymd(lastBiz), cards: [], checklist: [] };
    var todo = function (date, text, level) { out.checklist.push({ date: date, text: text, level: level || "info" }); };

    // 1) 연금계좌 세액공제
    var type = input.incomeType === "comprehensive" ? "comprehensive" : "salary";
    var salary = n(input.salary), ps = n(input.ps), irp = n(input.irp);
    var c0 = TC.calcPensionCredit({ incomeType: type, salary: salary, ps: ps, irp: irp });
    var psRoom = Math.max(0, TC.PS_CAP - ps);
    var room = c0.roomToCap;
    var payRoom = Math.max(0, TC.PAY_CAP - ps - irp);
    var credit = { id: "credit", title: "연금저축·IRP 세액공제", status: "ok", headline: "", detail: [], actions: [] };
    if (salary <= 0) {
      credit.status = "info";
      credit.headline = "올해 과세 소득이 없으면 세액공제로 돌려받을 세금이 없습니다.";
      credit.detail.push("납입은 과세이연(운용수익 비과세 후 연금소득세)을 위해 할 수 있지만, 공제 목적이라면 소득이 있는 해에 넣는 것이 유리합니다.");
    } else if (room > 0) {
      credit.status = "todo";
      var fillPs = Math.min(psRoom, room), fillIrp = room - fillPs;
      credit.headline = r1(room).toLocaleString("ko-KR") + "만원을 더 넣으면 약 " + r1(room * c0.rate).toLocaleString("ko-KR") + "만원을 더 돌려받습니다.";
      credit.detail.push("지금까지 공제 대상 " + r1(c0.eligible).toLocaleString("ko-KR") + "만원 / 한도 " + TC.TOTAL_CAP + "만원, 공제율 " + (c0.rate * 100).toFixed(1) + "%.");
      credit.detail.push("예상 공제액: 지금 " + r1(c0.baseCredit).toLocaleString("ko-KR") + "만원 → 한도까지 채우면 " + r1(c0.baseCredit + room * c0.rate).toLocaleString("ko-KR") + "만원.");
      credit.actions.push((fillPs > 0 ? "연금저축 " + r1(fillPs) + "만원" : "") + (fillPs > 0 && fillIrp > 0 ? " + " : "") + (fillIrp > 0 ? "IRP " + r1(fillIrp) + "만원" : "") + " 추가 납입");
      credit.actions.push("세액공제는 산출세액에서 빼는 방식이라, 낼 세금보다 많이 공제받을 수는 없습니다(홈택스 모의계산으로 확인).");
      todo(out.lastBizDay, "연금저축·IRP 추가 납입 " + r1(room) + "만원(올해 입금분까지 올해 공제)", "todo");
    } else {
      credit.headline = "세액공제 한도(" + TC.TOTAL_CAP + "만원)를 모두 채웠습니다.";
      credit.detail.push("예상 공제액 " + r1(c0.baseCredit).toLocaleString("ko-KR") + "만원(공제율 " + (c0.rate * 100).toFixed(1) + "%).");
      if (payRoom > 0) credit.detail.push("공제는 끝났지만 납입 한도는 " + r1(payRoom).toLocaleString("ko-KR") + "만원 남았습니다. 추가 납입분은 과세이연 효과만 있습니다.");
    }
    credit.meter = { value: c0.eligible, max: TC.TOTAL_CAP, label: "공제 한도 " + TC.TOTAL_CAP + "만원 중 " + r1(c0.eligible) + "만원" };
    c0.notices.filter(function (x) { return x.level === "warn"; }).forEach(function (x) { credit.detail.push("⚠️ " + x.text); if (credit.status === "ok") credit.status = "warn"; });
    out.cards.push(credit);

    // 2) ISA 만기 → 연금계좌 이전
    var mat = parseDate(input.isaMaturity), isaAmt = n(input.isaAmount), isaTr = n(input.isaTransfer);
    if (mat || isaTr > 0) {
      var isa = { id: "isa", title: "ISA 만기 자금 연금계좌 이전", status: "ok", headline: "", detail: [], actions: [] };
      var maxUseful = ISA_CAP / ISA_RATE; // 3,000만원이면 추가 공제 최대
      if (mat) {
        var deadline = new Date(mat.getTime() + ISA_DAYS * DAY);
        var left = daysBetween(now, deadline);
        isa.detail.push("만기일 " + ymd(mat) + " → 이전 기한 " + ymd(deadline) + "(만기 후 " + ISA_DAYS + "일).");
        if (mat > now) {
          isa.status = "info";
          isa.headline = "만기까지 " + daysBetween(now, mat) + "일 남았습니다.";
        } else if (left < 0) {
          isa.status = isaTr > 0 ? "ok" : "warn";
          isa.headline = isaTr > 0 ? "이전을 마쳤습니다." : "이전 기한이 " + (-left) + "일 지났습니다. 추가 세액공제는 받을 수 없습니다.";
        } else {
          isa.status = isaTr > 0 ? "ok" : "todo";
          isa.headline = isaTr > 0 ? "이전을 마쳤습니다." : "이전 기한까지 " + left + "일 남았습니다.";
          if (!isaTr) todo(ymd(deadline), "ISA 만기 자금을 연금계좌로 이전(" + ISA_DAYS + "일 기한)", "todo");
        }
        if (deadline.getFullYear() > year && !isaTr && left >= 0) {
          isa.detail.push("이전한 날이 속한 해의 연말정산에 반영됩니다. 12월 31일까지 옮기면 올해, 1월 이후면 내년 공제입니다. 올해 낼 세금이 적다면 내년에 옮기는 편이 나을 수 있습니다.");
        }
      }
      var basis = isaTr > 0 ? isaTr : Math.min(isaAmt, maxUseful);
      if (basis > 0) {
        var ic = Math.min(basis * ISA_RATE, ISA_CAP);
        isa.detail.push((isaTr > 0 ? "이전액 " : "이전 가능액 ") + r1(basis).toLocaleString("ko-KR") + "만원 × 10% = 추가 세액공제 " + r1(ic).toLocaleString("ko-KR") + "만원(최대 " + ISA_CAP + "만원)." );
      }
      if (isaAmt > maxUseful || isaTr > maxUseful) isa.detail.push("추가 공제는 " + maxUseful.toLocaleString("ko-KR") + "만원 이전에서 최대입니다. 그 이상은 과세이연 효과만 있습니다.");
      isa.actions.push("이전액은 연금계좌 연 납입 한도(1,800만원)와 별도로 인정됩니다.");
      out.cards.push(isa);
    }

    // 3) 금융소득 2,000만원
    var interest = n(input.interest), dividend = n(input.dividend), expected = n(input.finExpected);
    if (interest + dividend + expected > 0) {
      var fi = FI.calcFinancialIncome({ interest: interest + expected, dividend: dividend, otherBase: n(input.otherBase) });
      var fc = { id: "fin", title: "금융소득 2,000만원 기준", status: "ok", headline: "", detail: [], actions: [] };
      fc.detail.push("올해 예상 금융소득 " + r1(fi.total).toLocaleString("ko-KR") + "만원(지금까지 " + r1(interest + dividend).toLocaleString("ko-KR") + " + 연말까지 " + r1(expected).toLocaleString("ko-KR") + ").");
      if (fi.total > FI.LIMIT) {
        fc.status = "warn";
        fc.headline = "기준을 " + r1(fi.over).toLocaleString("ko-KR") + "만원 넘어 종합과세 대상입니다.";
        fc.detail.push("금융소득 관련 세금(지방세 포함) 약 " + r1(fi.tax).toLocaleString("ko-KR") + "만원, 분리과세만이라면 " + r1(fi.sepOnlyTax).toLocaleString("ko-KR") + "만원.");
      } else if (fi.total > FI.LIMIT * 0.9) {
        fc.status = "todo";
        fc.headline = "기준까지 " + r1(fi.room).toLocaleString("ko-KR") + "만원 남았습니다. 연말 이자·배당을 조심하세요.";
      } else {
        fc.headline = "기준까지 " + r1(fi.room).toLocaleString("ko-KR") + "만원 여유가 있습니다.";
      }
      if (fc.status !== "ok") {
        fc.actions.push("만기가 남은 예금·채권의 이자 지급일을 내년으로 미루기(이자는 받은 날이 속한 해의 소득)");
        fc.actions.push("새로 받을 이자·배당은 ISA·연금계좌 안에서 받기");
        if (fc.status === "todo") todo(out.lastBizDay, "금융소득 2,000만원 넘지 않게 연말 이자 지급 일정 확인", "todo");
      }
      fc.meter = { value: fi.total, max: FI.LIMIT, label: "기준 " + FI.LIMIT.toLocaleString("ko-KR") + "만원 중 " + r1(fi.total).toLocaleString("ko-KR") + "만원" };
      if (fi.total > FI.NHIS_LINE) fc.detail.push("1,000만원을 넘어 지역가입자 건강보험료 소득에 반영됩니다(이 사이트의 건보 모델 기준).");
      out.cards.push(fc);
    }

    // 4) 사적연금 1,500만원
    var pp = n(input.privatePension);
    if (pp > 0) {
      var pc = { id: "private", title: "사적연금 1,500만원 기준", status: "ok", headline: "", detail: [], actions: [] };
      pc.detail.push("연금저축·IRP에서 올해 받은 연금 중 과세 대상(퇴직금 재원·비과세 원금 제외) " + r1(pp).toLocaleString("ko-KR") + "만원.");
      if (pp > PRIVATE_LIMIT) {
        pc.status = "warn";
        pc.headline = "기준을 " + r1(pp - PRIVATE_LIMIT).toLocaleString("ko-KR") + "만원 넘었습니다.";
        pc.detail.push("전액을 16.5% 분리과세하거나 다른 소득과 합산(종합과세)하는 것 중 유리한 쪽을 내년 5월 종합소득세 신고 때 고를 수 있습니다.");
      } else {
        var ppRoom = PRIVATE_LIMIT - pp;
        pc.status = ppRoom < 150 ? "todo" : "ok";
        pc.headline = "기준까지 " + r1(ppRoom).toLocaleString("ko-KR") + "만원 남았습니다.";
        if (pc.status === "todo") {
          pc.actions.push("12월 남은 연금 수령을 줄이거나 1월로 미루면 저율(3.3~5.5%) 분리과세를 유지할 수 있습니다.");
          todo(out.lastBizDay, "사적연금 연 1,500만원 넘지 않게 12월 수령액 확인", "todo");
        }
      }
      pc.meter = { value: pp, max: PRIVATE_LIMIT, label: "기준 " + PRIVATE_LIMIT.toLocaleString("ko-KR") + "만원 중 " + r1(pp).toLocaleString("ko-KR") + "만원" };
      out.cards.push(pc);
    }

    // 5) 내년부터 달라지는 기준값
    if (TR && TR.years && TR.years[year + 1]) {
      var nx = TR.years[year + 1], cur = TR.years[year] || TR.years[TR.latest];
      var ch = [];
      if (cur && nx.ltciRateOfNhis !== cur.ltciRateOfNhis) ch.push("장기요양보험료율 건강보험료의 " + cur.ltciRateOfNhis + "% → " + nx.ltciRateOfNhis + "%");
      if (cur && nx.nhisRate !== cur.nhisRate) ch.push("건강보험료율 " + cur.nhisRate + "% → " + nx.nhisRate + "%");
      if (cur && nx.npEmployeeRate !== cur.npEmployeeRate) ch.push("국민연금 근로자 부담 " + cur.npEmployeeRate + "% → " + nx.npEmployeeRate + "%");
      if (cur && nx.nhisMinMonthly !== cur.nhisMinMonthly) ch.push("건보 최저보험료 월 " + cur.nhisMinMonthly.toLocaleString("ko-KR") + "원 → " + nx.nhisMinMonthly.toLocaleString("ko-KR") + "원");
      if (TR.unemployment) {
        var u0 = TR.unemployment(year), u1 = TR.unemployment(year + 1);
        if (u1.year === year + 1 && u1.lower !== u0.lower) ch.push("실업급여 1일 하한 " + Math.round(u0.lower * 1e6).toLocaleString("ko-KR") + "원 → " + Math.round(u1.lower * 1e6).toLocaleString("ko-KR") + "원");
      }
      if (ch.length) {
        out.cards.push({ id: "next", title: (year + 1) + "년부터 달라지는 기준", status: "info",
          headline: ch.length + "가지가 바뀝니다" + (TR.isPartial(year + 1) ? "(일부 값은 아직 미확정)" : "") + ".",
          detail: ch, actions: ["시뮬레이터의 ‘보험료율 기준 연도’를 " + (year + 1) + "년으로 바꿔 차이를 확인하세요."] });
      }
    }

    todo(year + "-12-31", "올해 마지막 날: 연금저축·IRP 납입과 ISA 이전은 금융회사 마감 시간 전에 끝내기(마지막 평일 " + out.lastBizDay + ")", "info");
    out.checklist.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var seen = {};
    out.checklist = out.checklist.filter(function (x) { var k = x.date + x.text; if (seen[k]) return false; seen[k] = 1; return true; });
    return out;
  }

  global.SimulatorYearEnd = { plan: plan, lastWeekday: lastWeekday, PRIVATE_LIMIT: PRIVATE_LIMIT, ISA_DAYS: ISA_DAYS };

  // ---------------- 화면 연결 ----------------
  if (typeof document === "undefined" || !document.getElementById("yeForm")) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };
  var FIELDS = ["yeType", "yeSalary", "yePs", "yeIrp", "yeIsaMat", "yeIsaAmt", "yeIsaTr", "yeInterest", "yeDividend", "yeFinExp", "yeOtherBase", "yePrivate"];
  var KEY = "pension_yearend_v1";
  var LABEL = { ok: "✅ 확인", todo: "📝 할 일", warn: "⚠️ 주의", info: "ℹ️ 참고" };

  function read() {
    return {
      incomeType: $("yeType").value, salary: $("yeSalary").value, ps: $("yePs").value, irp: $("yeIrp").value,
      isaMaturity: $("yeIsaMat").value, isaAmount: $("yeIsaAmt").value, isaTransfer: $("yeIsaTr").value,
      interest: $("yeInterest").value, dividend: $("yeDividend").value, finExpected: $("yeFinExp").value,
      otherBase: $("yeOtherBase").value, privatePension: $("yePrivate").value,
    };
  }
  function render() {
    var r = plan(read(), new Date());
    $("yeDays").textContent = r.daysLeft > 0 ? "올해가 " + r.daysLeft + "일 남았습니다" : "오늘이 올해 마지막 날입니다";
    $("yeDaysSub").textContent = r.year + "년 · 마지막 평일 " + r.lastBizDay + " · 할 일 " + r.checklist.filter(function (x) { return x.level === "todo"; }).length + "개";
    $("yeCards").innerHTML = r.cards.map(function (c) {
      var meter = "";
      if (c.meter && c.meter.max > 0) {
        var p = Math.max(0, c.meter.value / c.meter.max * 100);
        meter = '<div class="ye-meter' + (p > 100 ? " over" : "") + '" role="meter" aria-valuemin="0" aria-valuemax="' + c.meter.max + '" aria-valuenow="' + Math.round(c.meter.value) + '" aria-label="' + esc(c.meter.label) + '"><i style="width:' + Math.min(100, p).toFixed(1) + '%"></i></div><div class="ye-meter-txt">' + esc(c.meter.label) + " (" + Math.round(p) + "%)</div>";
      }
      return '<article class="ye-card ye-' + c.status + '"><div class="ye-badge">' + LABEL[c.status] + '</div><h3>' + esc(c.title) + '</h3><p class="ye-head">' + esc(c.headline) + "</p>" + meter +
        (c.detail.length ? "<ul>" + c.detail.map(function (d) { return "<li>" + esc(d) + "</li>"; }).join("") + "</ul>" : "") +
        (c.actions.length ? '<div class="ye-act">' + c.actions.map(function (a) { return "<div>→ " + esc(a) + "</div>"; }).join("") + "</div>" : "") + "</article>";
    }).join("");
    $("yeList").innerHTML = r.checklist.map(function (x) {
      return '<li class="ye-' + x.level + '"><span class="ye-date">' + esc(x.date.slice(5).replace("-", "/")) + "</span> " + esc(x.text) + "</li>";
    }).join("");
    try { localStorage.setItem(KEY, JSON.stringify(read())); } catch (_) {}
  }
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved) {
      var map = { yeType: "incomeType", yeSalary: "salary", yePs: "ps", yeIrp: "irp", yeIsaMat: "isaMaturity", yeIsaAmt: "isaAmount", yeIsaTr: "isaTransfer", yeInterest: "interest", yeDividend: "dividend", yeFinExp: "finExpected", yeOtherBase: "otherBase", yePrivate: "privatePension" };
      Object.keys(map).forEach(function (id) { if (saved[map[id]] !== undefined && saved[map[id]] !== null) $(id).value = saved[map[id]]; });
    }
  } catch (_) {}
  FIELDS.forEach(function (id) { $(id).addEventListener("input", render); $(id).addEventListener("change", render); });

  // 시뮬레이터 값 불러오기: 마지막 작업 상태에서 올해(달력 연도) 값을 가져옵니다(명목).
  var E = global.SimulatorEngine;
  function merge(base, over) {
    if (over === null || typeof over !== "object" || Array.isArray(over)) return over === undefined ? base : over;
    var o = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    Object.keys(over).forEach(function (k) { o[k] = base && typeof base[k] === "object" && !Array.isArray(base[k]) ? merge(base[k], over[k]) : over[k]; });
    return o;
  }
  if (E && $("yeLoad")) {
    $("yeLoad").hidden = false;
    $("yeLoadBtn").addEventListener("click", function () {
      var msg = $("yeLoadMsg"), st = null;
      try {
        var raw = JSON.parse(localStorage.getItem("fi_cif_simulator_last_state_v1") || "null");
        if (raw && raw.state) {
          if (raw.state.taxConfig) E.migrateTaxConfig(raw.state.taxConfig);
          st = merge(E.createDefaultState(), raw.state);
        }
      } catch (_) { st = null; }
      if (!st) { msg.textContent = "저장된 시뮬레이터 상태가 없습니다. 시뮬레이터에서 플랜을 만든 뒤 다시 눌러 주세요."; return; }
      st.meta.valueMode = "nominal";
      var y = new Date().getFullYear();
      var rec = E.runSimulation(JSON.parse(JSON.stringify(st))).yearlyRecords.find(function (x) { return x.year === y; });
      if (!rec) { msg.textContent = y + "년은 시뮬레이션 기간 밖입니다(기준 연도를 확인하세요)."; return; }
      var w = function (v) { return Math.round((v || 0) * 100); };
      $("yeSalary").value = w(rec.salary * 12);
      $("yeDividend").value = w(rec.stockDiv * 12);
      $("yePrivate").value = w(rec.privateTaxableAnnual);
      if (rec.isaTransfer > 0) $("yeIsaTr").value = w(rec.isaTransfer);
      msg.textContent = rec.label + " 값을 불러왔습니다: 총급여 " + w(rec.salary * 12).toLocaleString("ko-KR") + "만원, 배당 " + w(rec.stockDiv * 12).toLocaleString("ko-KR") + "만원, 사적연금 과세대상 " + w(rec.privateTaxableAnnual).toLocaleString("ko-KR") + "만원. 연금저축·IRP 납입액과 이자는 직접 입력하세요.";
      render();
    });
  }
  render();
})(typeof window !== "undefined" ? window : globalThis);
