/* 시작 마법사 — 질문 몇 개로 시뮬레이션 초기값을 채웁니다. 금액 입력은 만원, 상태는 백만원 단위로 변환합니다.
 * 계산 로직(buildStateFromAnswers, validateAnswers)과 화면 연결(wizard.html)을 한 파일에 둡니다. */
(function (global) {
  "use strict";

  var KEY_STATE = "fi_cif_wizard_state_v1";     // simulation.html?wizard=1 이 읽어 가는 임시 상태
  var KEY_ANSWERS = "fi_cif_wizard_answers_v1"; // 마지막 답변(다음에 미리 채움)

  var DEFAULTS = {
    currentAge: 50, retireAge: 60, endAge: 95,
    monthlySalary: 500,          // 월 세전 급여 (만원), 0이면 근로소득 없음
    npMonthly: 150,              // 국민연금 예상 월 수령액 (만원, 65세 기준), 0이면 없음
    retirement: 18000,           // 퇴직연금(DC·IRP) 평가액 (만원)
    pensionSavings: 8500,        // 연금저축 평가액 (만원)
    investments: 25000,          // 일반 투자(주식·ETF·펀드) 평가액 (만원)
    isa: 0,                      // ISA 평가액 (만원)
    housePrice: 85000,           // 거주주택 시세 (만원), 0이면 없음
    useReverseMortgage: false,   // 70세부터 주택연금
    targetMonthly: 400,          // 목표 월 생활비 (만원, 세후·현재가치)
    style: "balanced",           // conservative | balanced | aggressive
    // ---- 정년을 앞둔 직장인용 추가 질문(모두 선택) ----
    birthYear: "",               // 출생연도: 국민연금 받는 나이(1969년생 이후 65세 등)를 정합니다. 비우면 65세
    wagePeakAge: 0,              // 임금피크 시작 나이(0 = 없음)
    wagePeakCut: 0,              // 임금피크로 줄어드는 비율(%)
    dbSeverance: 0,              // DB형 퇴직금 예상액(만원, 퇴직할 때 받는 금액) → 퇴직 때 IRP로 받는 것으로 가정
    hasSpouse: false,            // 배우자 있음(부부 합산)
    spouseAgeDiff: -2,           // 배우자 나이 − 본인 나이
    spouseNp: 0,                 // 배우자 국민연금 예상 월액(만원)
    spouseSalary: 0,             // 배우자 월 세전 급여(만원, 0 = 직장 없음)
  };
  /** 출생연도별 국민연금 노령연금 받는 나이(국민연금공단 기준) */
  function npStartAge(birthYear) {
    var y = Number(birthYear);
    if (!(y > 1900)) return 65;
    return y >= 1969 ? 65 : y >= 1965 ? 64 : y >= 1961 ? 63 : y >= 1957 ? 62 : 61;
  }

  // 투자 성향 → 연 수익률 가정 (%, 예측이 아닌 단순 가정)
  var STYLES = {
    conservative: { label: "보수형", growth: 3.5, dividendAcct: 3.0, price: 3.0, dividend: 3.5, note: "수익률 낮게, 변동은 작게 가정" },
    balanced: { label: "중립형", growth: 5.0, dividendAcct: 3.5, price: 4.0, dividend: 3.8, note: "시뮬레이션 기본 가정" },
    aggressive: { label: "적극형", growth: 7.0, dividendAcct: 3.0, price: 6.0, dividend: 3.5, note: "수익률 높게 가정(낙관적일 수 있음)" },
  };

  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function man2m(v) { return Math.max(0, num(v, 0)) / 100; } // 만원 → 백만원

  /** 입력 검증: { 필드: 오류메시지 } (비어 있으면 통과) */
  function validateAnswers(a) {
    var e = {};
    var cur = num(a.currentAge, NaN), ret = num(a.retireAge, NaN), end = num(a.endAge, NaN);
    if (!(cur >= 20 && cur <= 85)) e.currentAge = "현재 나이는 20~85세 사이로 입력하세요.";
    if (!(ret >= 40 && ret <= 85)) e.retireAge = "은퇴 목표 나이는 40~85세 사이로 입력하세요.";
    else if (cur >= 20 && ret < cur) e.retireAge = "은퇴 목표 나이는 현재 나이보다 작을 수 없습니다. 이미 은퇴했다면 현재 나이와 같게 입력하세요.";
    if (!(end >= 65 && end <= 110)) e.endAge = "계산 종료 나이는 65~110세 사이로 입력하세요.";
    else if (end <= ret) e.endAge = "계산 종료 나이는 은퇴 목표 나이보다 커야 합니다.";
    ["monthlySalary", "npMonthly", "retirement", "pensionSavings", "investments", "isa", "housePrice", "targetMonthly"].forEach(function (k) {
      var v = num(a[k], NaN);
      if (!(v >= 0)) e[k] = "0 이상의 숫자를 입력하세요(만원 단위).";
    });
    if (num(a.monthlySalary, 0) >= 3000) e.monthlySalary = "월 급여가 3,000만원 이상입니다. 만원 단위가 맞는지 확인하세요(예: 500만원 = 500).";
    if (num(a.targetMonthly, 0) >= 3000) e.targetMonthly = "목표 생활비가 월 3,000만원 이상입니다. 만원 단위가 맞는지 확인하세요.";
    if (!STYLES[a.style]) e.style = "투자 성향을 선택하세요.";
    if (a.birthYear !== "" && a.birthYear !== undefined && a.birthYear !== null) {
      var by = num(a.birthYear, NaN);
      if (!(by >= 1940 && by <= 2005)) e.birthYear = "출생연도를 네 자리로 입력하세요(예: 1971). 모르면 비워 두세요.";
    }
    var wp = num(a.wagePeakAge, 0);
    if (wp && !(wp > cur && wp < ret)) e.wagePeakAge = "임금피크 시작 나이는 현재 나이와 은퇴 나이 사이여야 합니다. 없으면 0.";
    var wc = num(a.wagePeakCut, 0);
    if (!(wc >= 0 && wc <= 90)) e.wagePeakCut = "줄어드는 비율은 0~90% 사이로 입력하세요.";
    ["dbSeverance", "spouseNp", "spouseSalary"].forEach(function (k) { if (!(num(a[k], 0) >= 0)) e[k] = "0 이상의 숫자를 입력하세요(만원 단위)."; });
    if (num(a.dbSeverance, 0) >= 300000) e.dbSeverance = "퇴직금이 30억원 이상입니다. 만원 단위가 맞는지 확인하세요(예: 2억원 = 20000).";
    return e;
  }

  /** 답변으로 시뮬레이션 상태를 만듭니다. E는 SimulatorEngine. */
  function buildStateFromAnswers(E, raw) {
    var a = Object.assign({}, DEFAULTS, raw || {});
    var st = E.createDefaultState();
    var cur = num(a.currentAge, 50), ret = num(a.retireAge, 60), end = num(a.endAge, 95);
    var style = STYLES[a.style] || STYLES.balanced;

    st.meta.title = "시작 마법사 결과";
    st.meta.currentAge = cur;
    st.meta.endAge = Math.max(end, cur + 1);
    st.target.startAge = ret;                  // 연금·배당 수령 개시 나이(계좌형 연금·주식 개시 나이가 이 값에 연동)
    st.target.netMonthly = man2m(a.targetMonthly);
    st.target.enabled = false;                 // 목표는 '목표 역산'과 목표 패널에서 사용 (자동조절은 사용자가 켬)

    // 근로소득: 은퇴 전까지
    var E0 = st.assets.earnedIncome;
    var working = man2m(a.monthlySalary) > 0 && ret > cur;
    E0.enabled = working;
    if (working) {
      E0.startAge = cur; E0.workYears = ret - cur; E0.monthlyGrossSalary = man2m(a.monthlySalary); E0.phases = [];
      // 임금피크: 시작 나이부터 은퇴까지 월급을 줄입니다(기본 구간 + 줄어든 구간).
      var wp = num(a.wagePeakAge, 0), wc = Math.max(0, Math.min(90, num(a.wagePeakCut, 0)));
      if (wp > cur && wp < ret && wc > 0) {
        E0.workYears = wp - cur;
        E0.phases = [{ startAge: wp, years: ret - wp, monthlyGross: man2m(a.monthlySalary) * (1 - wc / 100), change: 0 }];
      }
    }

    // 국민연금
    var np = st.assets.nationalPension;
    np.enabled = man2m(a.npMonthly) > 0;
    var npAge = npStartAge(a.birthYear);
    if (np.enabled) { np.startAge = npAge; np.baseAge = npAge; np.monthlyAmountAtStart = man2m(a.npMonthly); }

    // 계좌형 연금·주식·ISA
    var dc = st.assets.dcPension, ps = st.assets.pensionSavings, sp = st.assets.stockPortfolio, isa = st.assets.isa;
    dc.enabled = man2m(a.retirement) > 0;
    if (dc.enabled) { dc.currentBalance = man2m(a.retirement); dc.growthReturnRate = style.growth; dc.dividendReturnRate = style.dividendAcct; dc.contribEndAge = ret; dc.monthlyContrib = 0; }
    // 퇴직연금(DC·IRP) 합산 입력은 DC로 처리하고, IRP 칸은 DB형 퇴직금을 받는 곳으로 씁니다.
    var irp = st.assets.irp, db = man2m(a.dbSeverance);
    irp.enabled = db > 0;
    if (irp.enabled) {
      // 퇴직할 때 IRP로 받는 금액이 정확히 '예상액'이 되도록 지금 가치로 할인해 넣습니다(퇴직 전 수익률만큼 다시 불어남).
      var yrs = Math.max(0, ret - cur), r = style.growth / 100;
      irp.currentBalance = Math.round(db / Math.pow(1 + r, yrs) * 1000) / 1000;
      irp.returnRate = style.growth; irp.dividendRate = 0; irp.contribEndAge = ret; irp.monthlyContrib = 0;
      irp.severancePrincipalRatio = 100; // 전액 퇴직소득(연금으로 받으면 퇴직소득세 30~40% 감면)
    }
    ps.enabled = man2m(a.pensionSavings) > 0;
    if (ps.enabled) { ps.currentBalance = man2m(a.pensionSavings); ps.growthReturnRate = style.growth; ps.dividendReturnRate = style.dividendAcct; ps.contribEndAge = ret; ps.monthlyContrib = 0; }
    sp.enabled = man2m(a.investments) > 0;
    if (sp.enabled) { sp.currentBalance = man2m(a.investments); sp.priceReturnRate = style.price; sp.dividendRate = style.dividend; sp.contribEndAge = ret; sp.monthlyContrib = 0; }
    isa.enabled = man2m(a.isa) > 0;
    if (isa.enabled) { isa.currentBalance = man2m(a.isa); isa.monthlyContrib = 0; isa.returnRate = style.price; isa.dividendRate = 1.0; }
    st.assets.privatePension.enabled = false; // 개인연금(보험)은 마법사에서 묻지 않음 — 시뮬레이션에서 직접 추가

    // 주택
    var hs = st.assets.housing;
    hs.enabled = man2m(a.housePrice) > 0;
    if (hs.enabled) {
      hs.currentMarketPrice = man2m(a.housePrice);
      hs.useReverseMortgage = !!a.useReverseMortgage;
      hs.rmStartAge = Math.max(55, Math.max(70, ret));
    }

    // 배우자(부부 합산)
    var spz = st.spouse;
    spz.enabled = !!a.hasSpouse;
    if (spz.enabled) {
      spz.ageDiff = Math.round(num(a.spouseAgeDiff, -2));
      spz.np.enabled = man2m(a.spouseNp) > 0;
      if (spz.np.enabled) { spz.np.monthlyAmountAtStart = man2m(a.spouseNp); spz.np.startAge = a.birthYear ? npStartAge(num(a.birthYear, 0) - spz.ageDiff) : 65; }
      var sAge = cur + spz.ageDiff;
      spz.work.enabled = man2m(a.spouseSalary) > 0 && sAge < 60;
      if (spz.work.enabled) { spz.work.startAge = sAge; spz.work.workYears = Math.max(1, 60 - sAge); spz.work.monthlyGrossSalary = man2m(a.spouseSalary); }
    }
    // 이미 은퇴한 경우 연동 값 보정(엔진이 target.startAge를 계좌 개시 나이에 반영)
    return st;
  }

  global.SimulatorWizard = {
    DEFAULTS: DEFAULTS, STYLES: STYLES, KEY_STATE: KEY_STATE, KEY_ANSWERS: KEY_ANSWERS,
    validateAnswers: validateAnswers, buildStateFromAnswers: buildStateFromAnswers, npStartAge: npStartAge,
  };

  // ----- 화면 연결 (wizard.html) -----
  if (typeof document === "undefined" || !document.getElementById("wzForm")) return;
  var $ = function (id) { return document.getElementById(id); };
  var E = global.SimulatorEngine, A = global.SimulatorAnalysis;
  var fields = ["birthYear", "currentAge", "retireAge", "endAge", "monthlySalary", "wagePeakAge", "wagePeakCut", "npMonthly", "dbSeverance", "retirement", "pensionSavings", "investments", "isa", "housePrice", "targetMonthly", "spouseAgeDiff", "spouseNp", "spouseSalary"];
  var steps = [].slice.call(document.querySelectorAll(".wz-step"));
  var cur = 0;

  function readAnswers() {
    var a = {};
    fields.forEach(function (k) { a[k] = $("wz_" + k).value; });
    a.style = (document.querySelector('input[name="wz_style"]:checked') || {}).value || "balanced";
    a.useReverseMortgage = $("wz_rm").checked;
    a.hasSpouse = $("wz_hasSpouse").checked;
    return a;
  }
  function writeAnswers(a) {
    fields.forEach(function (k) { if (a[k] !== undefined) $("wz_" + k).value = a[k]; });
    var r = document.querySelector('input[name="wz_style"][value="' + (a.style || "balanced") + '"]'); if (r) r.checked = true;
    $("wz_rm").checked = !!a.useReverseMortgage;
    $("wz_hasSpouse").checked = !!a.hasSpouse;
    syncSpouse(); syncNpLabel();
  }
  function syncSpouse() { var box = $("wzSpouseBox"); if (box) box.hidden = !$("wz_hasSpouse").checked; }
  function syncNpLabel() {
    var y = $("wz_birthYear").value, lab = $("wzNpAge");
    if (lab) lab.textContent = y ? npStartAge(y) + "세(" + y + "년생)부터" : "받기 시작할 때";
  }
  var stepFields = [["birthYear", "currentAge", "retireAge", "endAge", "monthlySalary", "wagePeakAge", "wagePeakCut"], ["npMonthly", "dbSeverance", "retirement", "pensionSavings", "investments", "isa"], ["housePrice", "targetMonthly", "style", "spouseNp", "spouseSalary"], []];

  function showErrors(errs, only) {
    fields.concat(["style"]).forEach(function (k) {
      var box = $("err_" + k); if (!box) return;
      var msg = errs[k];
      box.textContent = (!only || only.indexOf(k) !== -1) && msg ? msg : "";
    });
  }
  function stepErrors(i) {
    var errs = validateAnswers(readAnswers());
    var only = stepFields[i] || [];
    var mine = {}; only.forEach(function (k) { if (errs[k]) mine[k] = errs[k]; });
    showErrors(errs, only);
    return Object.keys(mine).length === 0;
  }
  function go(i) {
    cur = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach(function (s, idx) { s.hidden = idx !== cur; });
    $("wzProgress").style.width = ((cur + 1) / steps.length) * 100 + "%";
    $("wzStepText").textContent = (cur + 1) + " / " + steps.length + " 단계";
    $("wzPrev").hidden = cur === 0;
    $("wzNext").hidden = cur === steps.length - 1;
    $("wzApply").hidden = cur !== steps.length - 1;
    if (cur === steps.length - 1) renderSummary();
    window.scrollTo(0, 0);
  }

  var pct = function (v) { return v === null || v === undefined ? "-" : Math.round(v * 100) + "%"; };
  // 만원 금액을 "2억원", "1억 8,000만원", "500만원"처럼 읽기 쉽게
  var won = function (man) {
    man = Math.round(num(man, 0));
    if (Math.abs(man) < 10000) return man.toLocaleString("ko-KR") + "만원";
    var e = Math.floor(Math.abs(man) / 10000), r = Math.abs(man) % 10000;
    return (man < 0 ? "-" : "") + e + "억" + (r ? " " + r.toLocaleString("ko-KR") + "만원" : "원");
  };
  var fmtMan = function (m) { return won(m * 100); };

  function renderSummary() {
    var a = readAnswers(), errs = validateAnswers(a);
    var box = $("wzSummary"), prev = $("wzPreview");
    if (Object.keys(errs).length) {
      box.innerHTML = '<div class="wz-err">입력을 확인해 주세요: ' + Object.keys(errs).map(function (k) { return errs[k]; }).join(" ").replace(/</g, "&lt;") + "</div>";
      prev.innerHTML = ""; $("wzApply").disabled = true; return;
    }
    $("wzApply").disabled = false;
    var s = STYLES[a.style];
    box.innerHTML = "<ul>" +
      "<li>현재 " + a.currentAge + "세 → " + a.retireAge + "세 은퇴 → " + a.endAge + "세까지 계산" + (num(a.monthlySalary, 0) > 0 && a.retireAge > a.currentAge ? ", 은퇴 전 월 급여 " + won(a.monthlySalary) + "(세전)" : ", 근로소득 없음") + "</li>" +
      (num(a.wagePeakAge, 0) && num(a.wagePeakCut, 0) ? "<li>임금피크: " + a.wagePeakAge + "세부터 월급 " + a.wagePeakCut + "% 감소</li>" : "") +
      "<li>국민연금 " + (num(a.npMonthly, 0) > 0 ? npStartAge(a.birthYear) + "세부터 월 " + won(a.npMonthly) + (a.birthYear ? "" : " (출생연도를 넣으면 받는 나이가 정확해집니다)") : "없음") + "</li>" +
      (num(a.dbSeverance, 0) > 0 ? "<li>DB형 퇴직금 " + won(a.dbSeverance) + " → " + a.retireAge + "세 퇴직 때 IRP로 받아 연금으로 나눠 받는 것으로 가정</li>" : "") +
      (a.hasSpouse ? "<li>배우자: 나이 차 " + a.spouseAgeDiff + "세, 국민연금 월 " + won(a.spouseNp) + (num(a.spouseSalary, 0) > 0 ? ", 월급 " + won(a.spouseSalary) + "(60세까지)" : "") + "</li>" : "") +
      "<li>자산: 퇴직연금 " + won(a.retirement) + " · 연금저축 " + won(a.pensionSavings) + " · 일반 투자 " + won(a.investments) + " · ISA " + won(a.isa) + "</li>" +
      "<li>주택 " + (num(a.housePrice, 0) > 0 ? won(a.housePrice) + (a.useReverseMortgage ? ", 70세부터 주택연금" : ", 주택연금 미사용") : "없음") + "</li>" +
      "<li>목표 월 생활비 " + won(a.targetMonthly) + "(세후·현재가치) · " + s.label + " (" + s.note + ")</li></ul>";
    if (!E || !A) { prev.innerHTML = ""; return; }
    try {
      var st = buildStateFromAnswers(E, a);
      var real = JSON.parse(JSON.stringify(st)); real.meta.valueMode = "real";
      var sim = E.runSimulation(real);
      var sum = sim.summary;
      var rep = A.incomeReplacement(E, st);
      var warns = A.analyzeWarnings(E.runSimulation(JSON.parse(JSON.stringify(st))), st).slice(0, 3);
      var rec65 = sim.yearlyRecords.find(function (r) { return r.age === 65; });
      prev.innerHTML = '<div class="wz-kpis">' +
        '<div><span>은퇴기간 월평균 세후 실수령</span><strong>' + fmtMan(sum.avgNetCif) + '</strong><small>현재가치</small></div>' +
        '<div><span>65세 월 실수령</span><strong>' + (rec65 ? fmtMan(rec65.netCif) : "-") + '</strong><small>현재가치</small></div>' +
        '<div><span>소득대체율(세후)</span><strong>' + (rep.ok ? pct(rep.netRatio) : "-") + '</strong><small>' + (rep.ok ? "은퇴 전 급여 대비" : "근로소득 없음") + '</small></div>' +
        '<div><span>종료 시점 순자산</span><strong>' + fmtMan(sum.finalNetWorth) + '</strong><small>현재가치</small></div></div>' +
        (warns.length ? '<ul class="wz-warns">' + warns.map(function (w) { return "<li>" + (w.level === "danger" ? "🚨 " : w.level === "warn" ? "⚠️ " : "ℹ️ ") + w.text.replace(/</g, "&lt;") + "</li>"; }).join("") + "</ul>" : '<p class="wz-ok">✅ 큰 위험 신호가 발견되지 않았습니다.</p>');
    } catch (err) { prev.innerHTML = '<p class="wz-err">미리보기를 계산하지 못했습니다: ' + String(err.message).replace(/</g, "&lt;") + "</p>"; }
  }

  $("wzNext").addEventListener("click", function () { if (stepErrors(cur)) go(cur + 1); });
  $("wzPrev").addEventListener("click", function () { go(cur - 1); });
  $("wzApply").addEventListener("click", function () {
    var a = readAnswers();
    if (Object.keys(validateAnswers(a)).length) return;
    try {
      localStorage.setItem(KEY_ANSWERS, JSON.stringify(a));
      localStorage.setItem(KEY_STATE, JSON.stringify(buildStateFromAnswers(E, a)));
    } catch (_) { $("wzMsg").textContent = "이 브라우저에서는 결과를 전달할 수 없습니다(저장소 사용 불가)."; return; }
    location.href = "simulation.html?wizard=1";
  });
  $("wzReset").addEventListener("click", function () { writeAnswers(DEFAULTS); showErrors({}); });
  fields.forEach(function (k) { $("wz_" + k).addEventListener("input", function () { showErrors(validateAnswers(readAnswers()), [k]); }); });
  $("wz_hasSpouse").addEventListener("change", syncSpouse);
  // 출생연도를 넣으면 현재 나이를 채우고(올해 기준, 생일 전이면 1살 적음) 국민연금 받는 나이를 보여 줍니다.
  $("wz_birthYear").addEventListener("change", function () {
    var y = num($("wz_birthYear").value, 0);
    if (y >= 1940 && y <= 2005) $("wz_currentAge").value = new Date().getFullYear() - y;
    syncNpLabel();
  });

  try { var saved = JSON.parse(localStorage.getItem(KEY_ANSWERS) || "null"); writeAnswers(saved || DEFAULTS); } catch (_) { writeAnswers(DEFAULTS); }
  go(0);
})(typeof window !== "undefined" ? window : globalThis);
