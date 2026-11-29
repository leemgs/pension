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

  global.SimulatorCases = {
    list: LIST,
    get: function (id) { return LIST.find((c) => c.id === id) || null; },
  };
})(typeof window !== "undefined" ? window : globalThis);
