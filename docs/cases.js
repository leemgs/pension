/* 가이드 사례: 학습 자료(연금·투자 가이드)의 예시를 시뮬레이터 상태로 재현합니다.
 * ?case=ID 로 시뮬레이터를, compare.html?cases=ID1,ID2 로 비교 화면을 바로 열 수 있습니다. */
(function (global) {
  "use strict";

  /** 연금저축 2억원을 매년 1,000만원씩 20년 수령 (가이드 3-4). 다른 소득·자산은 모두 끄고 수익률 0%, 물가 0%로 둡니다. */
  function pensionStart(E, startAge, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 55;
    st.meta.endAge = 90;
    st.meta.inflationRate = 0;
    st.meta.valueMode = "nominal";
    st.target.enabled = false;
    st.target.startAge = startAge;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    const ps = st.assets.pensionSavings;
    Object.assign(ps, {
      enabled: true, currentBalance: 200, growthReturnRate: 0, dividendReturnRate: 0, returnRate: 0, dividendRate: 0,
      monthlyContrib: 0, contribEndAge: 0, withdrawalMode: "period", payoutYears: 20, nonTaxablePrincipalRatio: 0, capAnnualLimit: true,
    });
    return st;
  }

  /** ISA에 매년 2,000만원씩 3년 납입 → 만기 6,000만원을 연금저축으로 이전 (가이드: 이전액의 10%, 최대 300만원 추가 세액공제) */
  function isaTransfer(E) {
    const st = E.createDefaultState();
    st.meta.title = "가이드 사례: ISA 3년 납입 후 연금저축으로 이전";
    st.meta.currentAge = 50;
    st.meta.endAge = 60;
    st.meta.inflationRate = 0;
    st.meta.valueMode = "nominal";
    st.target.enabled = false;
    st.target.startAge = 65;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.earnedIncome, { enabled: true, startAge: 50, workYears: 10, monthlyGrossSalary: 5 });
    Object.assign(st.assets.pensionSavings, { enabled: true, currentBalance: 0, monthlyContrib: 0, growthReturnRate: 0, dividendReturnRate: 0, returnRate: 0, dividendRate: 0, contribEndAge: 0 });
    Object.assign(st.assets.isa, {
      enabled: true, currentBalance: 0, monthlyContrib: 1.667, contribEndAge: 53, annualLimit: 20, totalLimit: 100,
      returnRate: 0, dividendRate: 0, maturityYears: 3, termYears: 3, exemptLimit: 2, transferRatio: 100, withdrawRatio: 0,
    });
    return st;
  }

  /** 국민연금만 있는 상태: 개시 나이별 월 수령액 비교 (가이드 3-5: 조기 −6%/년(최대 −30%), 연기 +7.2%/년(최대 +36%)) */
  function npStart(E, startAge, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 60;
    st.meta.endAge = 90;
    st.meta.inflationRate = 0;
    st.meta.valueMode = "nominal";
    st.target.enabled = false;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.nationalPension, {
      enabled: true, startAge, baseAge: 65, applyDeferralRule: true, monthlyAmountAtStart: 1.65,
      linkToInflation: false, customGrowthRate: 0, taxableRatio: 90,
    });
    return st;
  }

  /** 연금저축 3억원의 운용·배당수익만 인출(원금 보존) — 가이드 3-6 월배당 포트폴리오 */
  function incomeOnly(E, yieldPct, capLimit, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 60;
    st.meta.endAge = 90;
    st.meta.inflationRate = 0;
    st.meta.valueMode = "nominal";
    st.target.enabled = false;
    st.target.startAge = 60;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.pensionSavings, {
      enabled: true, currentBalance: 300, growthRatio: 0, dividendRatio: 100, growthReturnRate: 0, dividendReturnRate: yieldPct,
      returnRate: 0, dividendRate: yieldPct, monthlyContrib: 0, contribEndAge: 0, withdrawalMode: "income_only",
      nonTaxablePrincipalRatio: 0, capAnnualLimit: capLimit,
    });
    st.assets.irp.capAnnualLimit = capLimit; // 연금저축·IRP 합산 한도 플래그가 하나라도 켜져 있으면 합산 한도가 적용됨
    return st;
  }

  /** 4% 인출률 법칙 (가이드 3-6): 연금자산 3억원에서 첫해 4%(월 100만원)를 꺼내고 이후 매년 물가만큼 늘려 인출. 세금은 제외(세액공제 안 받은 원금 가정). */
  function rule4(E, events, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 60; st.meta.endAge = 90; st.meta.inflationRate = 2.2; st.meta.valueMode = "nominal";
    st.target.enabled = false; st.target.startAge = 60;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.pensionSavings, {
      enabled: true, currentBalance: 300, growthRatio: 100, dividendRatio: 0, growthReturnRate: 5.5, dividendReturnRate: 0,
      returnRate: 5.5, dividendRate: 0, monthlyContrib: 0, contribEndAge: 0,
      withdrawalMode: "fixed", fixedMonthly: 1.0, inflateFixed: true, nonTaxablePrincipalRatio: 100, capAnnualLimit: false,
    });
    st.assets.irp.capAnnualLimit = false;
    st.events = events;
    return st;
  }

  /** 은퇴 설계 종합 (가이드 3-1 '고정 현금흐름 계획'): 60세 은퇴, 목표 월 400만원(세후·현재가치)을 연금저축·주식에서 자동 인출, 국민연금 65세 월 150만원.
   *  mode: "flat"(생활비 일정) | "curve"(나이대별 생활비 + 고령기 의료·돌봄비) | "events"(곡선 + 일시 지출) */
  function retirementPlan(E, mode, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 60; st.meta.endAge = 95; st.meta.inflationRate = 2.2; st.meta.valueMode = "nominal";
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.nationalPension, { enabled: true, startAge: 65, baseAge: 65, applyDeferralRule: true, monthlyAmountAtStart: 1.5, linkToInflation: true, taxableRatio: 90 });
    Object.assign(st.assets.pensionSavings, {
      enabled: true, currentBalance: 600, growthRatio: 100, dividendRatio: 0, growthReturnRate: 5, dividendReturnRate: 0, returnRate: 5, dividendRate: 0,
      monthlyContrib: 0, contribEndAge: 0, withdrawalMode: "period", payoutYears: 20, cifMode: "auto", capAnnualLimit: false, nonTaxablePrincipalRatio: 0,
    });
    Object.assign(st.assets.stockPortfolio, {
      enabled: true, currentBalance: 350, currentPrincipalRatio: 75, priceReturnRate: 4, dividendRate: 3.8, monthlyContrib: 0, contribEndAge: 0,
      principalWithdrawalMode: "none", cifMode: "auto",
    });
    Object.assign(st.target, { enabled: true, netMonthly: 4.0, startAge: 60, measure: "net", basis: "real", priorityOrder: ["stockPortfolio", "pensionSavings", "irp", "dcPension", "privatePension"] });
    st.target.spending = { ...st.target.spending, enabled: mode !== "flat", healthStartAge: 78, healthMonthly: 1.0, healthExtraGrowth: 3.0 };
    st.events = mode === "events"
      ? [{ label: "자녀 결혼 지원", age: 62, amount: 100, kind: "out" }, { label: "주택 수리·리모델링", age: 68, amount: 30, kind: "out" }]
      : [];
    return st;
  }

  /** 55세 퇴직 표준 시나리오: 정년퇴직(55세) 직후부터 퇴직금(IRP)·연금저축 수령을 시작하고, 국민연금이 시작되는 65세 전까지 일반 투자자산과 연금계좌로 버티는 흐름.
   *  금액은 예시 가정입니다(퇴직금 3억·연금저축 1억·일반 투자 3억, 국민연금 65세 월 130만원, 목표 월 300만원). work=true면 56~60세 재취업(월 250만원)을 더합니다. */
  function retire55(E, work, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 55; st.meta.endAge = 95; st.meta.inflationRate = 2.2; st.meta.valueMode = "nominal";
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    // work: false(무소득) | true(56~60세 5년 월 250만원) | "phased"(단계별: 56~58세 월 250만원 → 59세 쉼 → 60~62세 월 150만원)
    Object.assign(st.assets.earnedIncome, {
      enabled: !!work, startAge: 56, workYears: work === "phased" ? 0 : 5, monthlyGrossSalary: 2.5,
      phases: work === "phased" ? [{ startAge: 56, years: 3, monthlyGross: 2.5, change: 0 }, { startAge: 60, years: 3, monthlyGross: 1.5, change: 0 }] : [],
    });
    Object.assign(st.assets.nationalPension, { enabled: true, startAge: 65, baseAge: 65, applyDeferralRule: true, monthlyAmountAtStart: 1.3, linkToInflation: true, taxableRatio: 90 });
    Object.assign(st.assets.irp, {
      enabled: true, currentBalance: 300, contribEndAge: 0, monthlyContrib: 0, growthRatio: 100, dividendRatio: 0, growthReturnRate: 4, dividendReturnRate: 0, returnRate: 4, dividendRate: 0,
      withdrawalMode: "period", payoutYears: 20, cifMode: "auto", capAnnualLimit: false, severancePrincipalRatio: 90, effectiveSeveranceTaxRate: 4.1, // 퇴직금 3억·근속 25년의 퇴직소득세 실효세율(지방소득세 제외, 퇴직금 IRP 이전 페이지 계산값)
     
    });
    Object.assign(st.assets.pensionSavings, {
      enabled: true, currentBalance: 100, contribEndAge: 0, monthlyContrib: 0, growthRatio: 100, dividendRatio: 0, growthReturnRate: 4, dividendReturnRate: 0,
      returnRate: 4, dividendRate: 0, withdrawalMode: "period", payoutYears: 25, cifMode: "auto", capAnnualLimit: false, nonTaxablePrincipalRatio: 0,
    });
    Object.assign(st.assets.stockPortfolio, {
      enabled: true, currentBalance: 300, currentPrincipalRatio: 85, priceReturnRate: 3, dividendRate: 3, monthlyContrib: 0, contribEndAge: 0,
      principalWithdrawalMode: "none", cifMode: "auto",
    });
    Object.assign(st.assets.housing, { enabled: true, currentMarketPrice: 700, useReverseMortgage: false });
    Object.assign(st.target, { enabled: true, netMonthly: 3.0, startAge: 55, measure: "net", basis: "real", priorityOrder: ["stockPortfolio", "pensionSavings", "irp", "dcPension", "privatePension"] });
    st.target.spending = { ...st.target.spending, enabled: true, healthStartAge: 78, healthMonthly: 1.0, healthExtraGrowth: 3.0 };
    st.events = [{ label: "자녀 결혼 지원", age: 60, amount: 100, kind: "out" }];
    return st;
  }

  /** 기초연금 비교용: 자산이 많지 않은 55세 퇴직 가구(퇴직금 IRP 1억·연금저축 5천만·일반 투자 5천만, 주택 3억, 국민연금 월 110만원, 목표 월 120만원).
   *  자산이 많으면 소득인정액이 선정기준액을 넘어 기초연금 대상이 아니므로, 수급 가능성이 있는 보통 자산 가구로 설정합니다. */
  function retire55Modest(E, bp, title) {
    const st = retire55(E, false, title);
    st.assets.irp.currentBalance = 100;
    st.assets.pensionSavings.currentBalance = 50;
    st.assets.stockPortfolio.currentBalance = 50;
    st.assets.housing.currentMarketPrice = 300;
    st.assets.nationalPension.monthlyAmountAtStart = 1.1;
    st.target.netMonthly = 1.2;
    st.events = [];
    if (bp) st.basicPension = { enabled: true, startAge: 65, monthly: 0.1749, linkToInflation: true };
    return st;
  }

  const depletionAge = (sim) => {
    const y = sim.yearlyRecords;
    const i = y.findIndex((r, k) => k > 0 && r.balances.financialTotal < 0.05 && y[k - 1].balances.financialTotal >= 0.05);
    return i < 0 ? null : y[i].age;
  };
  const won = (v) => Math.round(v * 100).toLocaleString("ko-KR") + "만원";

  /** 건강보험료 절감 사례 (가이드 3-7): 60세 은퇴 후 지역가입자가 3억원을 굴려 연 약 1,000만~1,350만원의 배당·분배금을 받는 경우.
   *  kind: "general"(일반 주식계좌 배당 4.5%) | "pension"(연금저축에서 같은 4.5% 수익만 인출) | "below"(일반 계좌 연 950만원) | "over"(일반 계좌 연 1,050만원)
   *  단순화: 국민연금·주택(재산 보험료)·물가는 제외해 계좌 종류와 배당 규모의 영향만 봅니다. */
  function nhisCase(E, kind, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 60; st.meta.endAge = 80; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
    st.target.enabled = false; st.target.startAge = 60;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    if (kind === "pension") {
      Object.assign(st.assets.pensionSavings, {
        enabled: true, currentBalance: 300, growthRatio: 0, dividendRatio: 100, growthReturnRate: 0, dividendReturnRate: 4.5,
        returnRate: 0, dividendRate: 4.5, monthlyContrib: 0, contribEndAge: 0, withdrawalMode: "income_only",
        nonTaxablePrincipalRatio: 0, capAnnualLimit: false, startAge: 60,
      });
      st.assets.irp.capAnnualLimit = false;
    } else {
      const rate = kind === "below" ? 3.1667 : kind === "over" ? 3.5 : 4.5; // 연 950만 / 1,050만 / 1,350만원
      Object.assign(st.assets.stockPortfolio, {
        enabled: true, currentBalance: 300, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: rate,
        monthlyContrib: 0, contribEndAge: 0, principalWithdrawalMode: "none", startAge: 60,
      });
    }
    return st;
  }

  const avgRec = (sim, key) => sim.yearlyRecords.reduce((a, r) => a + r[key], 0) / sim.yearlyRecords.length;
  const nhisText = (sim) =>
    `월평균 건강보험료 ${won(avgRec(sim, "nhis"))} · 세금 ${won(avgRec(sim, "tax"))} · 세후 실수령 ${won(avgRec(sim, "netCif"))}`;

  /** 인출 전략 사례 (가이드 3-3). 모두 60세부터 3억원을 수익률 0%로 나눠 받는 단순 상황(다른 소득·건보료 제외)으로 세금 차이만 비교합니다.
   *  kind "ps": 연금저축 — years(수령 기간), nontax(세액공제 안 받은 원금 비중 %)
   *  kind "dc": 퇴직연금 — years, 이연퇴직소득 100%·퇴직소득세 실효세율 10% 가정 (연금 수령 연차 10년 이하 30%, 11년차부터 40% 감면) */
  function withdrawalCase(E, kind, years, nontax, title) {
    const st = E.createDefaultState();
    st.meta.title = title;
    st.meta.currentAge = 60; st.meta.endAge = 90; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
    st.target.enabled = false; st.target.startAge = 60;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    const flat = { growthRatio: 0, dividendRatio: 0, growthReturnRate: 0, dividendReturnRate: 0, returnRate: 0, dividendRate: 0, monthlyContrib: 0, contribEndAge: 0, withdrawalMode: "period", payoutYears: years, startAge: 60 };
    if (kind === "ps") {
      Object.assign(st.assets.pensionSavings, flat, { enabled: true, currentBalance: 300, nonTaxablePrincipalRatio: nontax, capAnnualLimit: false });
      st.assets.irp.capAnnualLimit = false;
    } else {
      Object.assign(st.assets.dcPension, flat, { enabled: true, currentBalance: 300, severancePrincipalRatio: 100, effectiveSeveranceTaxRate: 10 });
    }
    return st;
  }
  const sumRec = (sim, key) => sim.yearlyRecords.reduce((a, r) => a + r[key] * 12, 0);
  const taxLine = (sim) => {
    const tax = sumRec(sim, "tax"), gross = sumRec(sim, "grossCif");
    return `총 세금 ${won(tax)} (수령액 대비 ${(gross > 0 ? (tax / gross) * 100 : 0).toFixed(1)}%)`;
  };

  const firstActive = (sim, key) => (sim.yearlyRecords.find((r) => r[key] > 1e-9) || {})[key] || 0;
  const npCheck = (ratio, label) => (sim) => {
    const m = firstActive(sim, "np");
    return { text: `월 ${Math.round(m * 100)}만원 (65세 기준 165만원 대비 ${label})`, ok: Math.abs(m - 1.65 * ratio) < 0.0005 };
  };
  const incomeCheck = (monthly, note) => (sim) => {
    const m = firstActive(sim, "ps");
    const annual = m * 12;
    return { text: `월 분배금 ${Math.round(m * 100)}만원 (연 ${Math.round(annual * 100).toLocaleString("ko-KR")}만원${note ? ", " + note : ""})`, ok: Math.abs(m - monthly) / monthly < 0.05 }; // 가이드의 '약' 금액: 월복리 계산과의 차이 5% 이내
  };

  const LIST = [
    {
      id: "retire55-base",
      title: "55세 퇴직 · 무소득 + 월 300만원 생활",
      desc: "55세에 정년퇴직해 소득이 없고, 퇴직금(IRP 3억)·연금저축 1억·일반 투자 3억으로 월 300만원(세후·현재가치)을 쓰는 경우입니다. 연금계좌는 55세부터 바로 수령할 수 있지만 국민연금은 65세(월 130만원 가정)부터라서, 그 10년을 일반 투자자산과 연금계좌로 버팁니다. 그 밖의 가정: 물가 2.2%, 60세 자녀 결혼 지원 1억원, 생활비 곡선과 78세부터 의료·돌봄비, 주택 7억원 보유(주택연금 미사용), 퇴직소득세 실효세율 4.1%(퇴직금 3억·근속 25년), 건강보험료는 퇴직 직후부터 지역가입자 기준(임의계속가입 36개월은 미반영). 금액은 예시이니 내 값으로 바꿔 보세요.",
      guide: "learn.html",
      compare: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui",
      build: (E) => retire55(E, false, "시나리오: 55세 퇴직 · 무소득"),
      check: (sim) => {
        const dep = depletionAge(sim);
        const r65 = sim.yearlyRecords.find((r) => r.age === 65);
        const stockOut = (sim.yearlyRecords.find((r) => r.balances.stock < 0.5) || {}).age;
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 일반 투자자산 ${stockOut ? stockOut + "세 소진" : "유지"} · 65세 시점 연금계좌 ${won(r65.balances.irp + r65.balances.ps + r65.balances.dc)}`, ok: true };
      },
    },
    {
      id: "retire55-work",
      title: "55세 퇴직 · 56~60세 재취업(월 250만원)",
      desc: "같은 조건에서 56~60세 5년간 재취업(세전 월 250만원)을 더합니다. 근로소득이 생활비 일부를 대신해 일반 투자자산과 연금계좌 소진이 늦춰지고 자산이 더 오래 갑니다. 재취업 소득은 가정이며 실제 50대 후반 이후 재취업은 소득이 더 낮거나 불안정할 수 있습니다. 실업급여와 재취업 시 직장 건강보험 전환은 단순화했습니다.",
      guide: "learn.html",
      compare: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui",
      build: (E) => retire55(E, true, "시나리오: 55세 퇴직 · 재취업"),
      check: (sim) => {
        const dep = depletionAge(sim);
        const r65 = sim.yearlyRecords.find((r) => r.age === 65);
        const stockOut = (sim.yearlyRecords.find((r) => r.balances.stock < 0.5) || {}).age;
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 일반 투자자산 ${stockOut ? stockOut + "세 소진" : "유지"} · 65세 시점 연금계좌 ${won(r65.balances.irp + r65.balances.ps + r65.balances.dc)}`, ok: true };
      },
    },
    {
      id: "retire55-phased",
      title: "55세 퇴직 · 단계별 재취업(56~58세 월 250만원 → 쉼 → 60~62세 월 150만원)",
      desc: "재취업 소득이 단계별로 달라지는 경우입니다. 56~58세 3년은 월 250만원, 59세는 쉬고, 60~62세 3년은 월 150만원으로 줄어듭니다(세전). 시뮬레이터의 근로소득 카드 '추가 근로 구간'에서 구간을 바꿔 볼 수 있습니다. 국민연금은 65세 개시라 조기 수령 감액은 해당하지 않습니다.",
      guide: "learn.html",
      compare: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui",
      build: (E) => retire55(E, "phased", "시나리오: 55세 퇴직 · 단계별 재취업"),
      check: (sim) => {
        const dep = depletionAge(sim);
        const r65 = sim.yearlyRecords.find((r) => r.age === 65);
        const stockOut = (sim.yearlyRecords.find((r) => r.balances.stock < 0.5) || {}).age;
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 일반 투자자산 ${stockOut ? stockOut + "세 소진" : "유지"} · 65세 시점 연금계좌 ${won(r65.balances.irp + r65.balances.ps + r65.balances.dc)}`, ok: true };
      },
    },
    {
      id: "retire55-loan",
      title: "55세 퇴직 · 무소득 + 주택담보대출 상환(잔액 1.5억·4.5%·10년)",
      desc: "무소득 사례에 주택담보대출 1.5억원(연 4.5%, 남은 10년, 원리금균등)을 더합니다. 연 상환액 약 1,870만원(월 약 155만원)이 55~64세 매년 나가며, 대출 원리금은 물가 연동 없이 고정됩니다. 시뮬레이터의 '생애 이벤트 > 대출 상환 계산해서 추가'에서 잔액·금리·기간을 바꿔 볼 수 있습니다. 변동금리·중도상환은 반영하지 않습니다.",
      guide: "learn.html",
      compare: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui",
      build: (E) => {
        const st = retire55(E, false, "시나리오: 55세 퇴직 · 대출 상환");
        // 원리금균등 월 상환액 × 12 (debt.js의 loanPlan과 같은 값: 잔액 150백만원·연 4.5%·10년 → 연 약 18.7백만원)
        const r = 0.045 / 12, n = 120;
        const yearly = 12 * 150 * r / (1 - Math.pow(1 + r, -n));
        st.events.push({ label: "주택담보대출 원리금 상환", kind: "out", amount: Math.round(yearly * 10) / 10, age: 55, years: 10, fixed: true });
        return st;
      },
      check: (sim) => {
        const dep = depletionAge(sim);
        const r65 = sim.yearlyRecords.find((r) => r.age === 65);
        const stockOut = (sim.yearlyRecords.find((r) => r.balances.stock < 0.5) || {}).age;
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 일반 투자자산 ${stockOut ? stockOut + "세 소진" : "유지"} · 65세 시점 연금계좌 ${won(r65.balances.irp + r65.balances.ps + r65.balances.dc)}`, ok: true };
      },
    },
    {
      id: "retire55-couple",
      title: "55세 퇴직 · 부부 합산(배우자 2세 연하: 근로 월 200만원 5년 + 국민연금 월 80만원)",
      desc: "무소득 사례에 배우자를 더합니다. 배우자는 2세 연하(본인 55세에 53세)로 53~57세 5년간 월 200만원(세전)을 벌고 65세부터 국민연금 월 80만원(본인 67세)을 받습니다. 배우자가 직장에 다니는 동안 본인은 소득·재산 요건(소득 연 2,000만원 이하·재산 과세표준 5.4억원 이하)을 충족하면 피부양자가 되어 건강보험료가 0원이 되고, 배우자의 소득세와 4대보험은 따로 계산해 가계에서 뺍니다. 배우자 자산은 입력하지 않았습니다. 시뮬레이터의 '배우자 (부부 합산)' 패널에서 바꿔 볼 수 있습니다.",
      guide: "learn.html",
      compare: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui",
      build: (E) => {
        const st = retire55(E, false, "시나리오: 55세 퇴직 · 부부 합산");
        st.spouse = {
          enabled: true, ageDiff: -2, nhisMode: "regional",
          np: { enabled: true, startAge: 65, monthlyAmountAtStart: 0.8, linkToInflation: true, taxableRatio: 90 },
          work: { enabled: true, startAge: 53, workYears: 5, monthlyGrossSalary: 2.0 },
        };
        return st;
      },
      check: (sim) => {
        const dep = depletionAge(sim);
        const r65 = sim.yearlyRecords.find((r) => r.age === 65);
        const stockOut = (sim.yearlyRecords.find((r) => r.balances.stock < 0.5) || {}).age;
        const depYears = sim.yearlyRecords.filter((r) => r.spouse && r.spouse.primaryDependent).length;
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 일반 투자자산 ${stockOut ? stockOut + "세 소진" : "유지"} · 65세 시점 연금계좌 ${won(r65.balances.irp + r65.balances.ps + r65.balances.dc)} · 본인 피부양자 ${depYears}년`, ok: true };
      },
    },
    {
      id: "retire55-ui",
      title: "55세 퇴직 · 무소득 + 실업급여(월 임금 500만원·피보험 25년)",
      desc: "무소득 사례에 실업급여를 더합니다. 정년퇴직으로 55세 1월부터 받고, 퇴직 전 3개월 평균 월 임금 500만원이면 평균임금의 60%가 1일 상한 68,100원을 넘어 상한이 적용됩니다. 50세 이상·피보험 10년 이상이라 소정급여일수는 270일(약 9개월)이며 총 약 1,839만원, 월 약 204만원입니다. 비과세이고 건강보험료 소득에 반영되지 않습니다. 시뮬레이터의 '실업급여' 패널에서 임금·피보험기간·재취업 시점을 바꿔 볼 수 있습니다. 대기기간과 구직활동 인정은 반영하지 않습니다.",
      guide: "learn.html",
      compare: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui",
      build: (E) => {
        const st = retire55(E, false, "시나리오: 55세 퇴직 · 실업급여");
        st.unemployment = { enabled: true, startAge: 55, startMonth: 1, monthlyAvgWage: 5.0, insuredYears: 25, eligible: true, reemployMonths: 0 };
        return st;
      },
      check: (sim) => {
        const dep = depletionAge(sim);
        const r65 = sim.yearlyRecords.find((r) => r.age === 65);
        const stockOut = (sim.yearlyRecords.find((r) => r.balances.stock < 0.5) || {}).age;
        const got = sim.yearlyRecords.reduce((a, r) => a + (r.unemployment || 0) * 12, 0);
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 일반 투자자산 ${stockOut ? stockOut + "세 소진" : "유지"} · 65세 시점 연금계좌 ${won(r65.balances.irp + r65.balances.ps + r65.balances.dc)} · 실업급여 합계 ${won(got)}`, ok: true };
      },
    },
    {
      id: "retire55-bp-off",
      title: "55세 퇴직 · 보통 자산 가구 (기초연금 미반영)",
      desc: "기초연금 효과를 비교하기 위한 기준 사례입니다. 퇴직금 IRP 1억·연금저축 5천만·일반 투자 5천만원, 주택 3억원, 국민연금 월 110만원, 목표 월 120만원(세후·현재가치)이며 기초연금은 반영하지 않습니다. 자산이 많은 가구는 소득인정액이 선정기준액을 넘어 기초연금 대상이 아니라서 보통 자산 가구로 정했습니다.",
      guide: "learn.html",
      compare: "retire55-bp-off,retire55-bp-on,retire55-care",
      build: (E) => retire55Modest(E, false, "시나리오: 55세 퇴직 · 보통 자산 · 기초연금 미반영"),
      check: (sim) => {
        const dep = depletionAge(sim);
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"}`, ok: true };
      },
    },
    {
      id: "retire55-bp-on",
      title: "55세 퇴직 · 보통 자산 가구 + 기초연금(65세부터 월 약 17.5만원)",
      desc: "같은 가구에 기초연금을 더합니다. 65세 시점 소득인정액이 월 약 175만원으로 선정기준액(2026년 단독 월 247만원) 이하여서 수급 대상으로 추정됩니다. 국민연금이 기준연금액의 150%(약 52.5만원)를 넘어 연계감액 가능성이 있어 최대액(월 약 35만원)의 절반인 월 약 17.5만원만 보수적으로 반영했습니다. 비과세이고 건강보험료 소득에 반영되지 않으며, 수급 여부는 65세 시점에 한 번만 판단합니다. 시뮬레이터의 '기초연금' 패널에서 '자동 판정으로 채우기'로 내 설정에 맞게 구할 수 있습니다.",
      guide: "learn.html",
      compare: "retire55-bp-off,retire55-bp-on,retire55-care",
      build: (E) => retire55Modest(E, true, "시나리오: 55세 퇴직 · 보통 자산 · 기초연금 반영"),
      check: (sim) => {
        const dep = depletionAge(sim);
        const r70 = sim.yearlyRecords.find((r) => r.age === 70);
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 70세 기초연금 월 ${won(r70.basicPension)}(명목)`, ok: true };
      },
    },
    {
      id: "retire55-care",
      title: "55세 퇴직 · 보통 자산 가구 + 의료·돌봄 비용(보험료 월 15만원·연 5% 인상, 82세부터 5년 돌봄 월 150만원)",
      desc: "같은 보통 자산 가구에 의료·돌봄 비용을 현실적으로 반영합니다. 실손·간병보험료는 55세에 월 15만원으로 시작해 해마다 5%씩 올라 30년간 이어지고, 82세부터 5년은 장기요양·돌봄 본인부담으로 월 150만원(현재가치)이 더 듭니다. 금액은 예시이며 실제 보험료와 본인부담(급여·비급여·간병인 비용)에 맞춰 바꾸세요. 시뮬레이터의 '생애 이벤트 > 의료·돌봄 비용 계산해서 추가'로 같은 항목을 넣을 수 있습니다.",
      guide: "learn.html",
      compare: "retire55-bp-off,retire55-bp-on,retire55-care",
      build: (E) => {
        const st = retire55Modest(E, false, "시나리오: 55세 퇴직 · 보통 자산 · 의료·돌봄 비용");
        st.events.push({ label: "실손·간병보험료", kind: "out", amount: 1.8, age: 55, years: 30, growth: 5 });
        st.events.push({ label: "장기요양·돌봄 본인부담", kind: "out", amount: 18, age: 82, years: 5 });
        return st;
      },
      check: (sim) => {
        const dep = depletionAge(sim);
        const tot = sim.yearlyRecords.reduce((a, r) => a + r.eventOut, 0);
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"} · 의료·돌봄 지출 합계 ${won(tot)}(명목)`, ok: true };
      },
    },
    {
      id: "pension-55",
      title: "연금저축 2억 · 55세부터 20년 수령",
      desc: "가이드 3-4: 2억원을 매년 1,000만원씩 55세부터 20년간 받는 경우. 수익률·물가 0%, 전액 세액공제 받은 원금으로 가정.",
      guide: "learn-guide.html#s3-4",
      compare: "pension-55,pension-65",
      expectTotalTax: 10.45, // 백만원 (가이드: 1,045만원)
      build: (E) => pensionStart(E, 55, "가이드 사례: 연금저축 2억 · 55세부터 수령"),
    },
    {
      id: "pension-65",
      title: "연금저축 2억 · 65세부터 20년 수령",
      desc: "가이드 3-4: 같은 2억원을 65세부터 받으면 낮은 세율(4.4%·3.3%) 구간을 더 많이 써서 세금이 줄어듭니다.",
      guide: "learn-guide.html#s3-4",
      compare: "pension-55,pension-65",
      expectTotalTax: 8.8, // 백만원 (가이드: 880만원)
      build: (E) => pensionStart(E, 65, "가이드 사례: 연금저축 2억 · 65세부터 수령"),
    },
    {
      id: "isa-transfer",
      title: "ISA 3년 납입 후 연금저축으로 이전",
      desc: "가이드 1-4: ISA에 매년 2,000만원씩 3년 납입해 만기 6,000만원을 60일 내 연금계좌로 이전하면 이전액의 10%인 600만원이지만 최대 300만원까지 추가 세액공제됩니다. 수익률 0%로 가정.",
      guide: "learn-guide.html#s1-4",
      build: (E) => isaTransfer(E),
      /** 시뮬레이션 결과가 가이드 설명과 맞는지 확인해 배너에 표시 */
      check: (sim) => {
        const tr = sim.yearlyRecords.reduce((a, r) => a + r.isaTransfer, 0);
        const cr = sim.yearlyRecords.reduce((a, r) => a + r.isaCredit, 0);
        return {
          text: `연금저축 이전 ${Math.round(tr * 100)}만원 → 추가 세액공제 ${Math.round(cr * 100)}만원 (가이드: 이전액 6,000만원, 공제 한도 300만원)`,
          ok: Math.abs(tr - 60) < 0.005 && Math.abs(cr - 3) < 0.005,
        };
      },
    },
    {
      id: "np-early",
      title: "국민연금 60세 조기수령 (−30%)",
      desc: "가이드 3-5: 기준 65세보다 5년 앞당겨 받으면 매년 6%씩 감액되어 최대 30% 줄어듭니다(기준 월 165만원 가정).",
      guide: "learn-guide.html#s3-5",
      compare: "np-early,np-normal,np-late",
      build: (E) => npStart(E, 60, "가이드 사례: 국민연금 60세 조기수령"),
      check: npCheck(0.7, "−30%"),
    },
    {
      id: "np-normal",
      title: "국민연금 65세 정상수령",
      desc: "가이드 3-5: 기준 개시 나이(65세)에 받는 경우. 기준 월 165만원 가정.",
      guide: "learn-guide.html#s3-5",
      compare: "np-early,np-normal,np-late",
      build: (E) => npStart(E, 65, "가이드 사례: 국민연금 65세 정상수령"),
      check: npCheck(1, "±0%"),
    },
    {
      id: "np-late",
      title: "국민연금 70세 연기수령 (+36%)",
      desc: "가이드 3-5: 5년 늦추면 매년 7.2%씩 늘어 최대 36% 증액됩니다. 연기 기간(65~69세)에는 소득이 필요합니다.",
      guide: "learn-guide.html#s3-5",
      compare: "np-early,np-normal,np-late",
      build: (E) => npStart(E, 70, "가이드 사례: 국민연금 70세 연기수령"),
      check: npCheck(1.36, "+36%"),
    },
    {
      id: "income-4",
      title: "월배당 포트폴리오 · 3억 × 4% (안정형)",
      desc: "가이드 3-6: 연금자산 3억원에서 원금은 지키고 배당수익만 인출(수익률 4%) → 월 약 100만원.",
      guide: "learn-guide.html#s3-6",
      compare: "income-4,income-8",
      build: (E) => incomeOnly(E, 4, true, "가이드 사례: 월배당 3억 × 4%"),
      check: incomeCheck(1.0, "연 1,500만원 이하"),
    },
    {
      id: "income-8",
      title: "월배당 포트폴리오 · 3억 × 8% (균형형)",
      desc: "가이드 3-6: 수익률 8%면 월 약 200만원이지만 연 2,400만원이라 연 1,500만원 한도를 넘어 종합과세·16.5% 분리과세를 택해야 합니다(위험 신호 참고).",
      guide: "learn-guide.html#s3-6",
      compare: "income-4,income-8",
      build: (E) => incomeOnly(E, 8, false, "가이드 사례: 월배당 3억 × 8%"),
      check: incomeCheck(2.0, "연 1,500만원 초과"),
    },
    {
      id: "rule4-base",
      title: "4% 인출률 법칙 · 3억원, 일시 지출 없음",
      desc: "가이드 3-6: 연금자산 3억원에서 첫해 4%(월 약 100만원)를 꺼내고 이후 매년 물가만큼 늘려 인출합니다. 연 수익률 5.5%·물가 2.2%, 세금 제외 가정.",
      guide: "learn-guide.html#s3-6",
      compare: "rule4-base,rule4-events",
      build: (E) => rule4(E, [], "가이드 사례: 4% 인출률 법칙"),
      check: (sim) => {
        const dep = depletionAge(sim);
        return { text: dep ? `${dep}세에 금융자산 소진` : `90세 종료 시점에도 금융자산 ${won(sim.summary.finalFinancialBalanceReal)}(현재가치)이 남음`, ok: dep === null };
      },
    },
    {
      id: "rule4-events",
      title: "4% 인출률 법칙 + 일시 지출 (결혼 지원·큰 의료비)",
      desc: "같은 4% 인출에 63세 자녀 결혼 지원 1억원, 80세 큰 의료비 3천만원(현재가치)을 더하면 어떻게 될까요? 4% 법칙은 생활비 인출만 가정하므로 큰 일시 지출은 별도로 따져야 합니다.",
      guide: "learn-guide.html#s3-6",
      compare: "rule4-base,rule4-events",
      build: (E) => rule4(E, [{ label: "자녀 결혼 지원", age: 63, amount: 100, kind: "out" }, { label: "큰 의료비(일시)", age: 80, amount: 30, kind: "out" }], "가이드 사례: 4% 인출률 + 일시 지출"),
      check: (sim) => {
        const dep = depletionAge(sim);
        return { text: dep ? `${dep}세에 금융자산 소진 (일시 지출 1.3억원 반영, 기본 사례는 90세까지 유지)` : "90세까지 유지", ok: dep !== null && dep < 90 };
      },
    },
    {
      id: "plan-flat",
      title: "은퇴 설계 · 생활비 일정 (월 400만원)",
      desc: "가이드 3-1(고정 현금흐름 계획): 60세 은퇴, 연금저축 6억·주식 3.5억, 국민연금 65세 월 150만원으로 목표 월 400만원(세후·현재가치)을 95세까지 유지하는 기본 계획입니다.",
      guide: "learn-guide.html#s3-1",
      compare: "plan-flat,plan-curve,plan-events",
      build: (E) => retirementPlan(E, "flat", "가이드 사례: 은퇴 설계 · 생활비 일정"),
      check: (sim) => ({ text: `목표 미달 ${sim.summary.shortfallYears}년 · 종료 금융자산 ${won(sim.summary.finalFinancialBalanceReal)}(현재가치)`, ok: sim.summary.shortfallYears === 0 }),
    },
    {
      id: "plan-curve",
      title: "은퇴 설계 · 생활비 곡선 (나이 들수록 줄지만 의료·돌봄비 증가)",
      desc: "같은 자산에서 생활비는 75세부터 85%, 85세부터 80%로 줄지만 78세부터 의료·돌봄비(월 100만원, 일반 물가보다 연 3%p 빠르게 상승)가 더해집니다. 후기 부담이 일정한 경우와 어떻게 달라지는지 보세요.",
      guide: "learn-guide.html#s3-1",
      compare: "plan-flat,plan-curve,plan-events",
      build: (E) => retirementPlan(E, "curve", "가이드 사례: 은퇴 설계 · 생활비 곡선"),
      check: (sim) => ({ text: `목표 미달 ${sim.summary.shortfallYears}년 · 종료 금융자산 ${won(sim.summary.finalFinancialBalanceReal)}(현재가치)`, ok: sim.summary.shortfallYears === 0 }),
    },
    {
      id: "plan-events",
      title: "은퇴 설계 · 생활비 곡선 + 일시 지출 (결혼 지원·주택 수리)",
      desc: "곡선 사례에 62세 자녀 결혼 지원 1억원, 68세 주택 수리 3천만원(현재가치)을 더합니다. 일시 지출이 후기 자금을 어떻게 갉아먹는지 확인하고 지출 시기·금액을 바꿔 보세요.",
      guide: "learn-guide.html#s3-1",
      compare: "plan-flat,plan-curve,plan-events",
      build: (E) => retirementPlan(E, "events", "가이드 사례: 은퇴 설계 · 곡선 + 일시 지출"),
      check: (sim) => {
        const dep = depletionAge(sim);
        return { text: `목표 미달 ${sim.summary.shortfallYears}년${sim.summary.firstShortfallAge ? ` (${sim.summary.firstShortfallAge}세부터)` : ""} · ${dep ? dep + "세에 금융자산 소진" : "금융자산 유지"}`, ok: sim.summary.shortfallYears > 0 };
      },
    },
    {
      id: "nhis-general",
      title: "건보료 · 일반 계좌 배당 연 1,350만원 (3억 × 4.5%)",
      desc: "가이드 3-7: 지역가입자가 일반 주식계좌에서 연 1,350만원의 배당을 받으면 배당이 연 1,000만원을 넘어 전액이 건강보험료 소득에 반영되고, 배당소득세 15.4%도 냅니다.",
      guide: "learn-guide.html#s3-7",
      compare: "nhis-general,nhis-pension",
      build: (E) => nhisCase(E, "general", "가이드 사례: 건보료 · 일반 계좌 배당"),
      check: (sim) => ({ text: nhisText(sim), ok: avgRec(sim, "nhis") > 0.08 }),
    },
    {
      id: "nhis-pension",
      title: "건보료 · 연금계좌에서 같은 수익만 인출 (3억 × 4.5%)",
      desc: "가이드 3-7: 같은 3억원·같은 수익률이지만 연금저축에서 수익만 인출하면 사적연금소득으로 분류되어 건강보험료 소득에 반영되지 않고(이 시뮬레이터 기본 설정), 세금도 연금소득세(5.5%)로 줄어듭니다.",
      guide: "learn-guide.html#s3-7",
      compare: "nhis-general,nhis-pension",
      build: (E) => nhisCase(E, "pension", "가이드 사례: 건보료 · 연금계좌 인출"),
      check: (sim) => ({ text: nhisText(sim), ok: avgRec(sim, "nhis") < 0.03 }),
    },
    {
      id: "nhis-div-below",
      title: "건보료 · 배당 연 950만원 (1,000만원 선 아래)",
      desc: "가이드 3-7: 이자·배당 규모 관리. 일반 계좌 배당이 연 1,000만원 이하이면 건강보험료 소득에 반영되지 않아 최저 보험료만 냅니다.",
      guide: "learn-guide.html#s3-7",
      compare: "nhis-div-below,nhis-div-over",
      build: (E) => nhisCase(E, "below", "가이드 사례: 건보료 · 배당 950만원"),
      check: (sim) => ({ text: nhisText(sim), ok: avgRec(sim, "nhis") < 0.03 }),
    },
    {
      id: "nhis-div-over",
      title: "건보료 · 배당 연 1,050만원 (1,000만원 선 위)",
      desc: "가이드 3-7: 배당이 연 1,000만원을 100만원만 넘어도 배당 전액이 건강보험료 소득에 반영되어 월 보험료가 약 5만원 뛰어오릅니다. 기준선을 넘지 않게 규모와 시기를 조절하는 이유입니다.",
      guide: "learn-guide.html#s3-7",
      compare: "nhis-div-below,nhis-div-over",
      build: (E) => nhisCase(E, "over", "가이드 사례: 건보료 · 배당 1,050만원"),
      check: (sim) => ({ text: nhisText(sim), ok: avgRec(sim, "nhis") > 0.06 }),
    },
    {
      id: "wd-split",
      title: "인출 전략 · 연금저축 3억을 20년 분할 (연 1,500만원, 저율 구간)",
      desc: "가이드 3-3: 세액공제 받은 원금은 연 1,500만원 한도 안에서 받으면 연금소득세 3.3~5.5%만 냅니다. 3억원을 20년에 나눠 매년 1,500만원씩 받는 경우(다른 소득·건보료 제외).",
      guide: "learn-guide.html#s3-3",
      compare: "wd-split,wd-lump,wd-nontax",
      build: (E) => withdrawalCase(E, "ps", 20, 0, "가이드 사례: 연금저축 20년 분할"),
      check: (sim) => ({ text: `${taxLine(sim)} · ${sim.yearlyRecords[0].chosenTaxRule}`, ok: sim.yearlyRecords.slice(0, 20).every((r) => r.chosenTaxRule.indexOf("저율") !== -1) }),
    },
    {
      id: "wd-lump",
      title: "인출 전략 · 연금저축 3억을 10년 분할 (연 3,000만원, 한도 초과)",
      desc: "가이드 3-3: 같은 3억원을 10년에 몰아 받으면 매년 3,000만원이 1,500만원 한도를 넘어 종합과세(또는 16.5% 분리과세)를 택해야 합니다. 다른 소득이 없는 단순 조건에서도 세금이 늘고, 다른 소득이 있으면 차이가 더 커집니다.",
      guide: "learn-guide.html#s3-3",
      compare: "wd-split,wd-lump,wd-nontax",
      build: (E) => withdrawalCase(E, "ps", 10, 0, "가이드 사례: 연금저축 10년 분할(한도 초과)"),
      check: (sim) => ({ text: `${taxLine(sim)} · ${sim.yearlyRecords[0].chosenTaxRule}`, ok: sim.yearlyRecords[0].chosenTaxRule.indexOf("저율") === -1 && sumRec(sim, "tax") > 15 }),
    },
    {
      id: "wd-nontax",
      title: "인출 전략 · 같은 연 3,000만원이지만 세액공제 안 받은 원금 50%",
      desc: "가이드 3-3: 세액공제를 받지 않고 낸 원금은 세금 없이 꺼낼 수 있고 과세 대상(연 1,500만원)에도 합산되지 않습니다. 같은 연 3,000만원을 받아도 절반이 비과세 원금이면 저율 구간에 머물러 세금이 절반 수준으로 줄어듭니다.",
      guide: "learn-guide.html#s3-3",
      compare: "wd-split,wd-lump,wd-nontax",
      build: (E) => withdrawalCase(E, "ps", 10, 50, "가이드 사례: 비과세 원금 50% 활용"),
      check: (sim) => ({ text: `${taxLine(sim)} · ${sim.yearlyRecords[0].chosenTaxRule}`, ok: sim.yearlyRecords[0].chosenTaxRule.indexOf("저율") !== -1 && sumRec(sim, "tax") < 9 }),
    },
    {
      id: "wd-irp-long",
      title: "인출 전략 · 퇴직연금 3억을 20년 분할 (연차 11년 이상 감면 확대)",
      desc: "가이드 3-3: 퇴직연금을 1년에 한 번이라도 꾸준히 수령해 연차를 쌓으면 11년차부터 퇴직소득세 감면이 30%에서 40%로 커집니다(이연퇴직소득 100%, 실효세율 10% 가정). 매년 1,500만원씩 20년.",
      guide: "learn-guide.html#s3-3",
      compare: "wd-irp-long,wd-irp-mid,wd-irp-short",
      build: (E) => withdrawalCase(E, "dc", 20, 0, "가이드 사례: 퇴직연금 20년 분할"),
      check: (sim) => {
        const y = sim.yearlyRecords, t = (i) => y[i].tax * 12;
        return { text: `${taxLine(sim)} · 1~10년차 연 ${won(t(0))} → 11년차부터 연 ${won(t(10))}`, ok: t(10) < t(9) - 0.05 };
      },
    },
    {
      id: "wd-irp-mid",
      title: "인출 전략 · 퇴직연금 3억을 10년 분할 (연 3,000만원)",
      desc: "가이드 3-3: 10년에 나눠 받으면 모두 10년차 이내(감면 30%)라 11년차 이후 확대되는 감면을 받지 못합니다. 매년 3,000만원씩 10년.",
      guide: "learn-guide.html#s3-3",
      compare: "wd-irp-long,wd-irp-mid,wd-irp-short",
      build: (E) => withdrawalCase(E, "dc", 10, 0, "가이드 사례: 퇴직연금 10년 분할"),
      check: (sim) => ({ text: `${taxLine(sim)} · 매년 연 ${won(sim.yearlyRecords[0].tax * 12)}`, ok: Math.abs(sim.yearlyRecords[0].tax * 12 - 2.1) < 0.01 }),
    },
    {
      id: "wd-irp-short",
      title: "인출 전략 · 퇴직연금 3억을 5년에 몰아서 (연 6,000만원, 한도 초과)",
      desc: "가이드 3-3: 짧은 기간에 많이 받으면 연금수령한도를 넘는 금액은 연금 수령이 아닌 일반 퇴직소득세가 적용되어 세금이 가장 많아집니다. 매년 6,000만원씩 5년.",
      guide: "learn-guide.html#s3-3",
      compare: "wd-irp-long,wd-irp-mid,wd-irp-short",
      build: (E) => withdrawalCase(E, "dc", 5, 0, "가이드 사례: 퇴직연금 5년 몰아 받기"),
      check: (sim) => ({ text: taxLine(sim), ok: sumRec(sim, "tax") / sumRec(sim, "grossCif") > 0.08 }),
    },
  ];

  // ---- 시나리오 페이지용 주제·묶음 정보 ----
  const TOPICS = [
    { id: "retire55", icon: "🌅", title: "55세 퇴직 플랜", desc: "정년퇴직 직후(55세)부터 국민연금이 시작되는 65세까지의 10년을 어떻게 건너가는지 봅니다. 연금계좌는 55세부터 바로 수령할 수 있지만 국민연금은 65세부터라서, 그 사이는 일반 투자자산·연금계좌와 재취업 소득이 책임집니다." },
    { id: "timing", icon: "🗓️", title: "연금 수령 시기", desc: "언제부터 받느냐에 따라 총 세금과 누적 수령액이 어떻게 달라지는지 비교합니다." },
    { id: "withdraw", icon: "🧾", title: "인출 방식과 절세", desc: "연 1,500만원 한도, 비과세 원금, 퇴직연금 연차, 월배당 인출, ISA 이전처럼 세금을 줄이는 방법을 확인합니다." },
    { id: "health", icon: "🏥", title: "건강보험료", desc: "은퇴 후 지역가입자가 되었을 때 계좌 종류와 배당 규모가 보험료에 미치는 영향을 봅니다." },
    { id: "plan", icon: "🧭", title: "은퇴 설계와 지출", desc: "4% 인출률 법칙, 생활비 곡선, 결혼·수리비 같은 일시 지출까지 넣은 노후 자금 계획을 점검합니다." },
  ];

  // 묶음: key = compare 문자열(없으면 사례 id). short = 버튼 이름, insight = 핵심 결과 한 줄(가이드 설명과 같은 값)
  const GROUPS = [
    { topic: "retire55", key: "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui", title: "55세 정년퇴직 — 무소득 · 재취업 · 단계별 재취업 · 대출 상환 · 부부 합산 · 실업급여", guideLabel: "내 상황 점검",
      desc: "퇴직금 3억·연금저축 1억·일반 투자 3억, 목표 월 300만원 가정에서 56~60세 재취업 5년이 자산 수명을 얼마나 늘리는지 비교합니다.",
      insight: "무소득은 80세부터 목표 미달 → 재취업 5년이면 87세부터, 단계별(250만→쉼→150만원)이면 86세부터, 대출 1.5억 상환을 더하면 70세부터, 배우자 소득(근로 5년·국민연금)을 합치면 95세까지 거의 유지, 실업급여 9개월(약 1,839만원)만 더해도 81세부터", links: [{ text: "🏦 퇴직금 IRP 이전", href: "severance.html" }, { text: "🩺 퇴직 후 건강보험", href: "nhis.html" }], short: { "retire55-base": "무소득", "retire55-work": "재취업 5년", "retire55-phased": "단계별 재취업", "retire55-loan": "대출 상환", "retire55-couple": "부부 합산", "retire55-ui": "실업급여" } },
    { topic: "retire55", key: "retire55-bp-off,retire55-bp-on,retire55-care", title: "55세 정년퇴직(보통 자산) — 기초연금 · 의료·돌봄 비용", guideLabel: "내 상황 점검",
      desc: "보통 자산 가구의 55세 퇴직 · 무소득 조건에서 ① 65세부터 기초연금을 받을 때, ② 실손·간병보험료(월 15만원, 연 5% 인상)와 82~86세 장기요양·돌봄 본인부담(월 150만원)을 넣을 때를 기준과 비교합니다. 기초연금은 소득인정액이 선정기준액 이하일 때만 해당하며 국민연금이 많으면 연계감액으로 줄 수 있어 최대액의 절반만 반영했습니다.",
      insight: "기준은 81세부터 목표 미달 → 기초연금(월 약 17.5만원) 반영 시 84세부터, 의료·돌봄 비용(보험료 인상+돌봄 5년) 반영 시 72세부터", links: [{ text: "🧓 기초연금 모의판정", href: "basic-pension.html" }], short: { "retire55-bp-off": "기준", "retire55-bp-on": "기초연금 반영", "retire55-care": "의료·돌봄 비용" } },
    { topic: "timing", key: "pension-55,pension-65", title: "연금저축 2억원 — 55세 vs 65세부터 수령", guideLabel: "가이드 3-4",
      desc: "2억원을 매년 1,000만원씩 20년간 받을 때, 늦게 시작할수록 낮은 세율 구간을 더 많이 씁니다.",
      insight: "총 세금 1,045만원(55세 시작) → 880만원(65세 시작)", short: { "pension-55": "55세 시작", "pension-65": "65세 시작" } },
    { topic: "timing", key: "np-early,np-normal,np-late", title: "국민연금 — 조기(60세)·정상(65세)·연기(70세) 수령", guideLabel: "가이드 3-5",
      desc: "기준 월 165만원 가정에서 조기는 −30%, 연기는 +36%입니다. 누적 수령액이 역전되는 나이는 시뮬레이터의 '국민연금 손익분기' 패널에서 확인하세요.",
      insight: "월 115만원 / 165만원 / 224만원, 60~90세 총 수령액 430 / 515 / 566백만원", short: { "np-early": "60세 조기", "np-normal": "65세 정상", "np-late": "70세 연기" } },
    { topic: "withdraw", key: "wd-split,wd-lump,wd-nontax", title: "연금저축 인출 — 연 1,500만원 한도와 비과세 원금", guideLabel: "가이드 3-3",
      desc: "3억원을 20년 분할 / 10년 분할(한도 초과) / 같은 10년 분할이지만 세액공제 안 받은 원금 50%일 때 총 세금을 비교합니다.",
      insight: "총 세금 1,485만원 → 1,689만원 → 825만원", short: { "wd-split": "20년 분할", "wd-lump": "10년 분할", "wd-nontax": "비과세 원금 50%" } },
    { topic: "withdraw", key: "wd-irp-long,wd-irp-mid,wd-irp-short", title: "퇴직연금 인출 — 연차 쌓기", guideLabel: "가이드 3-3",
      desc: "퇴직연금 3억원을 20년 / 10년 / 5년에 나눠 받을 때 11년차부터 커지는 퇴직소득세 감면(30%→40%)을 비교합니다. 퇴직소득세 실효세율 10%는 가정입니다.",
      insight: "수령액 대비 세금 6.5% → 7.0% → 8.7%", short: { "wd-irp-long": "20년 분할", "wd-irp-mid": "10년 분할", "wd-irp-short": "5년 몰아서" } },
    { topic: "withdraw", key: "income-4,income-8", title: "월배당 포트폴리오 — 3억원 × 4% vs 8%", guideLabel: "가이드 3-6",
      desc: "연금자산 3억원에서 원금은 지키고 배당수익만 인출할 때 월 분배금과 연 1,500만원 한도 초과 여부를 봅니다.",
      insight: "월 98만원(연 1,179만원) vs 193만원(연 2,316만원, 한도 초과)", short: { "income-4": "4% (안정형)", "income-8": "8% (균형형)" } },
    { topic: "withdraw", key: "isa-transfer", title: "ISA 3년 납입 후 연금저축으로 이전", guideLabel: "가이드 1-4",
      desc: "ISA에 매년 2,000만원씩 3년 납입해 만기 자금을 연금계좌로 옮기면 이전액의 10%(최대 300만원)를 추가로 세액공제합니다(확정 법령 확인 필요).",
      insight: "이전 6,000만원 → 추가 세액공제 300만원", short: { "isa-transfer": "이 사례 열기" } },
    { topic: "health", key: "nhis-general,nhis-pension", title: "건강보험료 — 일반 계좌 배당 vs 연금계좌 인출", guideLabel: "가이드 3-7",
      desc: "같은 3억원·연 4.5% 수익을 일반 계좌 배당으로 받을 때와 연금저축에서 수익만 인출할 때의 건강보험료와 세금을 비교합니다.",
      insight: "월 건보료 9.2만원 → 2.2만원, 월 실수령 86만원 → 103만원", short: { "nhis-general": "일반 계좌", "nhis-pension": "연금계좌" } },
    { topic: "health", key: "nhis-div-below,nhis-div-over", title: "건강보험료 — 배당 연 1,000만원 선", guideLabel: "가이드 3-7",
      desc: "일반 계좌 배당이 연 1,000만원을 넘는 순간 전액이 건보료 소득에 반영되어 월 보험료가 뛰어오릅니다.",
      insight: "배당 950만원 월 2.2만원 → 1,050만원 월 7.1만원", short: { "nhis-div-below": "950만원", "nhis-div-over": "1,050만원" } },
    { topic: "plan", key: "rule4-base,rule4-events", title: "4% 인출률 법칙 vs 일시 지출", guideLabel: "가이드 3-6",
      desc: "3억원에서 첫해 4%를 꺼내 물가만큼 늘리는 인출이 90세까지 유지되는지, 결혼 지원·큰 의료비를 더하면 언제 소진되는지 봅니다.",
      insight: "90세에도 약 1.76억원 유지 → 일시 지출 반영 시 82세 소진", short: { "rule4-base": "4% 법칙", "rule4-events": "일시 지출 반영" } },
    { topic: "plan", key: "plan-flat,plan-curve,plan-events", title: "은퇴 설계 — 생활비 일정 · 곡선 · 일시 지출", guideLabel: "가이드 3-1",
      desc: "목표 월 400만원을 95세까지 유지하는 계획에서 생활비가 일정할 때, 나이대별 곡선과 의료·돌봄비를 넣을 때, 일시 지출까지 더할 때를 비교합니다.",
      insight: "종료 자산 약 3.1억 → 1.7억원 → 91세 소진", short: { "plan-flat": "생활비 일정", "plan-curve": "생활비 곡선", "plan-events": "곡선 + 일시 지출" } },
  ];

  /** 주제 → 묶음 → 사례 구조(시나리오 페이지용). 묶음에 속하지 않은 사례가 있으면 '기타'로 모읍니다. */
  function groups() {
    const used = new Set();
    const byTopic = TOPICS.map((t) => ({
      topic: t,
      groups: GROUPS.filter((g) => g.topic === t.id).map((g) => {
        const cs = LIST.filter((c) => (c.compare || c.id) === g.key);
        cs.forEach((c) => used.add(c.id));
        return {
          key: g.key, title: g.title, desc: g.desc, insight: g.insight, guideLabel: g.guideLabel, links: g.links || [],
          guide: cs.length ? cs[0].guide : "", compare: g.key.indexOf(",") !== -1 ? g.key : null,
          cases: cs.map((c) => ({ id: c.id, short: (g.short && g.short[c.id]) || c.title, title: c.title })),
        };
      }),
    }));
    const rest = LIST.filter((c) => !used.has(c.id));
    if (rest.length) byTopic.push({ topic: { id: "etc", icon: "📌", title: "기타", desc: "" }, groups: rest.map((c) => ({ key: c.id, title: c.title, desc: c.desc, insight: "", guideLabel: "가이드", guide: c.guide, compare: c.compare || null, cases: [{ id: c.id, short: "이 사례 열기", title: c.title }] })) });
    return byTopic;
  }

  global.SimulatorCases = {
    list: LIST,
    get: function (id) { return LIST.find((c) => c.id === id) || null; },
    topics: TOPICS,
    groups: groups,
  };
})(typeof window !== "undefined" ? window : globalThis);
