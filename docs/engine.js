// -*- coding: utf-8 -*-
/**
 * 노후 현금흐름(CIF) 및 한국 세법·지역건보료 정밀 시뮬레이션 엔진
 * 모든 금액 단위는 '백만원(1,000,000 원)' 기준입니다. (예: 1.5 = 150만원, 15.0 = 1,500만원, 100 = 1억원)
 */

(function (global) {
  "use strict";

  // 연도별 요율표 (taxrates.js가 먼저 로드되어야 합니다)
  function TR() {
    if (!global.SimulatorTaxRates) throw new Error("taxrates.js를 engine.js보다 먼저 불러와야 합니다.");
    return global.SimulatorTaxRates;
  }

  /** 예전에 저장된 상태(rateYear 없음)는 당시 요율로 고정해 결과가 바뀌지 않게 합니다. */
  function migrateTaxConfig(tc) {
    if (!tc || tc.rateYear !== undefined) return tc;
    var L = TR().legacy;
    tc.rateYear = "custom";
    ["nhisRate", "ltciRateOfNhis", "nhisPointValue", "npEmployeeRate", "npMonthlyCap", "nhisMinMonthly"].forEach(function (k) {
      if (tc[k] === undefined) tc[k] = L[k];
    });
    return tc;
  }

  // 기본 초기 상태
  function createDefaultState() {
    return {
      meta: {
        title: "나의 기본 은퇴 현금흐름 플랜",
        currentAge: 52,
        endAge: 95,
        baseYear: 2026,
        inflationRate: 2.2, // 연 물가상승률 (%)
        valueMode: "nominal", // 'nominal'(명목가치) | 'real'(현재가치/실질구매력)
        chartInterval: "yearly", // 'yearly'(연단위 보기 - 월평균 CIF) | 'monthly'(월단위 상세 보기)
      },
      target: {
        enabled: false, // 목표 생활비 자동조절 모드
        netMonthly: 5.0, // 목표 월 현금흐름 (백만원)
        measure: "net", // 'net'(세후 실수령 기준) | 'gross'(세전 기준)
        basis: "real", // 'real'(현재가치 기준, 매년 물가만큼 증액) | 'nominal'(명목 고정)
        startAge: 60, // 목표 생활비 적용 시작 나이
        priorityOrder: ["stockPortfolio", "pensionSavings", "irp", "dcPension", "privatePension"],
        objective: "netWorth", // 최적화 목적: 'netWorth'(금융자산+주택순자산) | 'financial'(금융자산만)
        // 생활비 곡선(지출 모델): 켜면 목표 월 금액이 연령에 따라 달라지고 의료·돌봄비가 더해집니다(현재가치 기준).
        spending: {
          enabled: false,
          activeUntilAge: 74, // 이 나이까지는 기본 생활비 100%
          midUntilAge: 84, // 이 나이까지는 midRatio
          midRatio: 85, // 중간기 생활비 비율 (%)
          lateRatio: 80, // 후기(midUntilAge 초과) 생활비 비율 (%)
          healthStartAge: 75, // 의료·돌봄비가 시작되는 나이
          healthMonthly: 0.5, // 시작 시점 월 의료·돌봄비 (백만원, 현재가치)
          healthExtraGrowth: 1.5, // 일반 물가 대비 추가 상승률 (%/년)
        },
      },
      // 생애 이벤트: 특정 나이에 한 번 들어오거나(in) 나가는(out) 돈. amount는 현재가치 백만원(물가만큼 증액)
      // { label, age, amount, kind: "out" | "in" }
      events: [],
      // 실업급여(구직급여): 켜면 퇴직 시점부터 소정급여일수 동안 월 지급액이 현금흐름에 더해집니다(비과세, 건강보험료 소득 미반영).
      // startAge·startMonth(해당 나이의 몇 월부터, 0~11), monthlyAvgWage(퇴직 전 3개월 평균 월 임금, 백만원), insuredYears(피보험기간),
      // eligible(비자발적 이직 등 수급자격), reemployMonths(수급 중 재취업까지 개월 수, 0이면 끝까지 수급)
      unemployment: { enabled: false, startAge: 55, startMonth: 1, monthlyAvgWage: 5.0, insuredYears: 25, eligible: true, reemployMonths: 0 },
      // 건강보험 임의계속가입: 켜면 퇴직 후 36개월 동안 지역가입자 대신 퇴직 전 평균 보수월액 기준 보험료를 냅니다(직장 근무 중에는 해당 없음).
      // startAge·startMonth(0~11), monthlyAvgWage(퇴직 전 12개월 평균 보수월액, 백만원), burdenPct(본인 부담 비율 %, 공단 안내에서 확정하지 못해 50 또는 100 선택)
      nhisContinue: { enabled: false, startAge: 55, startMonth: 1, monthlyAvgWage: 5.0, burdenPct: 50 },
      // 기초연금: 켜면 startAge부터 월 수령액(백만원, 현재가치·물가 연동)을 현금흐름에 더합니다(비과세, 건강보험료 소득 미반영).
      // 수급 여부·금액은 기초연금 모의판정 결과를 넣거나 패널의 '자동 판정으로 채우기'를 쓰세요. 수급 여부는 시작 시점 한 번만 판단합니다.
      basicPension: { enabled: false, startAge: 65, monthly: 0.3497, linkToInflation: true },
      // 배우자(부부 합산 모드): 켜면 배우자의 국민연금·근로소득과 그 세금·건강보험을 가계 현금흐름에 더합니다.
      // 나이는 본인 나이 + ageDiff(배우자가 연상이면 양수). 금액 단위 백만원. 자세한 단순화는 assumptions.html 참고.
      spouse: {
        enabled: false,
        ageDiff: -2,
        np: { enabled: true, startAge: 65, monthlyAmountAtStart: 0.8, linkToInflation: true, taxableRatio: 90 },
        work: { enabled: false, startAge: 55, workYears: 5, monthlyGrossSalary: 2.0 },
        nhisMode: "regional", // 'regional'(지역가입자 세대원) | 'dependent'(자녀 등의 피부양자, 보험료 0원)
      },
      taxConfig: {
        // 사적연금 1,500만원 초과 시 과세 방식: 'auto'(유리한 쪽 자동선택) | 'separate_165'(16.5% 분리과세 고정) | 'comprehensive'(종합과세 고정)
        privatePensionOver15MMode: "auto",
        hasSpouseDeduction: true, // 배우자 인적공제(150만원) 여부
        extraDependents: 0, // 추가 부양가족 수 (1인당 150만원)
        includePrivatePensionInNHIS: false, // 지역건보료 소득 산정 시 사적연금 포함 여부 (현행 실무는 공적연금 50%만 반영)
        includePropertyTaxInCost: true, // 거주주택 보유 재산세를 월간 발생비용에 포함할지 여부
        // 연도별 보험료율은 taxrates.js 기준 (rateYear: 적용 연도 또는 "custom")
        rateYear: TR().latest,
        nhisRate: TR().get(TR().latest).nhisRate, // 건강보험료율 (%)
        ltciRateOfNhis: TR().get(TR().latest).ltciRateOfNhis, // 노인장기요양보험료율 (건보료 대비 %)
        nhisPointValue: TR().get(TR().latest).nhisPointValue, // 지역가입자 재산 점수당 금액 (원)
        npEmployeeRate: TR().get(TR().latest).npEmployeeRate, // 국민연금 근로자 부담률 (%)
        npMonthlyCap: TR().get(TR().latest).npMonthlyCap, // 국민연금 기준소득월액 상한 (백만원)
      },
      assets: {
        // 0. 근로소득 (은퇴 전 또는 재취업 기간 급여 - 몇 년 동안 월 얼마)
        earnedIncome: {
          enabled: true,
          startAge: 52, // 근로 시작 나이
          workYears: 6, // 근로 기간 (몇 년 동안, 52~57세)
          monthlyGrossSalary: 5.0, // 세전 월 급여 (백만원, 500만원)
          // 추가 근로 구간(재취업 단계·소득 감소·쉬는 기간·겹치는 부업 등): { startAge, years, monthlyGross(백만원, 세전), change(연 증감률 %) }
          // 위 기본 구간과 합쳐서 계산하며 같은 나이에 겹치면 월 급여를 더합니다. 최대 10개.
          phases: [],
        },
        // 1. 국민연금
        nationalPension: {
          enabled: true,
          startAge: 65,
          baseAge: 65, // 기준 개시연령 (조기/연기 증감율 자동반영 기준)
          applyDeferralRule: true, // 기준연령 대비 조기(-6%/년) / 연기(+7.2%/년) 자동 반영 여부
          monthlyAmountAtStart: 1.65, // 개시 시점 예상 월 수령액 (현재가치 기준 백만원 = 165만원)
          linkToInflation: true, // 물가상승률 연동 여부
          customGrowthRate: 2.2, // 직접 지정 시 연 상승률 (%)
          taxableRatio: 90, // 과세대상 연금소득 비중 (%, 2002년 이후 납입분 비율)
          // 조기 수령 중 소득 감액(단순화): 켜면 조기 수령(startAge < baseAge) 기간(최대 baseAge 전까지)에 월 근로소득(세전)이 earlyIncomeLimit(백만원)를 넘는 달은
          // 국민연금을 지급하지 않는 것으로 계산합니다. 실제 규정(소득 기준·감액 또는 정지 방식)은 개정이 잦아 공단 확인이 필요합니다.
          earlyIncomeStop: false,
          earlyIncomeLimit: 3.193511,
        },
        // 2. 퇴직연금 DC
        dcPension: {
          enabled: true,
          currentBalance: 180.0, // 현재 평가액 (1억 8,000만원)
          contribEndAge: 58, // 은퇴(적립 종료) 나이
          monthlyContrib: 0.0, // 은퇴 전 월 납입액 (120만원)
          growthRatio: 60, // 성장형 자산 비중 (%)
          growthReturnRate: 5.0, // 성장형 자본수익률 (%)
          dividendRatio: 40, // 배당형 자산 비중 (%)
          dividendReturnRate: 3.5, // 배당형 배당수익률 (%)
          returnRate: 4.4, // 연평균 자본운용수익률 (%) (성장/배당 가중평균)
          dividendRate: 1.4, // 연평균 배당/이자수익률 (%)
          startAge: 60, // 연금 개시 나이
          withdrawalMode: "period", // 'period'(기간분할) | 'fixed'(월정액) | 'rate'(연정률) | 'income_only'(수익/배당만)
          payoutYears: 20, // 기간분할 수령 연수
          fixedMonthly: 1.2, // 월정액 인출 시 금액 (백만원)
          inflateFixed: false, // 월정액 물가연동 여부
          withdrawalRate: 5.0, // 연정률 인출 시 비율 (%)
          severancePrincipalRatio: 65,
          cifMode: "manual", // "manual"(직접 설정) | "auto"(목표 생활비 자동조절)
          effectiveSeveranceTaxRate: 5.5, // 원 퇴직소득세 실효세율 (%)
        },
        // 3. IRP (개인형 퇴직연금)
        irp: {
          enabled: true,
          currentBalance: 65.0, // 현재 평가액 (6,500만원)
          contribEndAge: 58,
          monthlyContrib: 0.0, // 월 추가납입
          returnRate: 4.2,
          dividendRate: 1.8,
          startAge: 60,
          withdrawalMode: "period",
          payoutYears: 20,
          fixedMonthly: 0.6,
          inflateFixed: false,
          withdrawalRate: 5.0,
          capAnnualLimit: true, // 연 1,500만원 절세 한도 적용 여부
          maxAnnualPayout: 15.0, // 연간 최대 수령 한도 (백만원, 1,500만원)
          severancePrincipalRatio: 40,
          cifMode: "manual",
          effectiveSeveranceTaxRate: 5.5,
        },
        // 4. 연금저축 (연금저축펀드/신탁/보험)
        pensionSavings: {
          enabled: true,
          currentBalance: 85.0, // 현재 평가액 (8,500만원)
          contribEndAge: 58,
          monthlyContrib: 0.0, // 월 납입
          growthRatio: 60, // 성장형 자산 비중 (%)
          growthReturnRate: 5.0, // 성장형 자본수익률 (%)
          dividendRatio: 40, // 배당형 자산 비중 (%)
          dividendReturnRate: 3.5, // 배당형 배당수익률 (%)
          returnRate: 4.4, // 성장/배당 가중평균
          dividendRate: 1.4,
          startAge: 60,
          withdrawalMode: "period",
          payoutYears: 25,
          fixedMonthly: 0.7,
          inflateFixed: false,
          withdrawalRate: 5.0,
          capAnnualLimit: true, // 연 1,500만원 절세 한도 적용 여부
          maxAnnualPayout: 15.0, // 연간 최대 수령 한도 (백만원, 1,500만원)
          nonTaxablePrincipalRatio: 10,
          cifMode: "manual",
        },
        // 5. 개인연금 (비과세 연금보험 등 - 몇 년 동안 월 얼마)
        privatePension: {
          enabled: true,
          startAge: 56, // 수령 개시 나이
          payoutYears: 10, // 몇 년 동안 (수령 기간)
          monthlyPayout: 1.0, // 월 얼마 (월 수령액, 백만원)
          currentBalance: 0.0,
          contribEndAge: 56,
          monthlyContrib: 0.0,
          returnRate: 3.5,
          dividendRate: 0.0,
          withdrawalMode: "period",
          fixedMonthly: 1.0,
          inflateFixed: false,
          withdrawalRate: 4.5,
          isTaxFree: true,
          cifMode: "manual",
        },
        // 6. 주식투자액 (국내/해외 주식 및 배당 ETF)
        stockPortfolio: {
          enabled: true,
          currentBalance: 250.0, // 현재 주식 평가액 (2억 5,000만원)
          currentPrincipalRatio: 75, // 현재 평가액 중 투자원금 비중 (%)
          contribEndAge: 58,
          monthlyContrib: 0.0, // 은퇴 전 월 추가 투자액 (150만원)
          priceReturnRate: 4.0, // 연평균 주가상승률(자본수익률, %)
          dividendRate: 3.8, // 연평균 세전 배당수익률 (%)
          startAge: 60, // 현금흐름(배당 수령 및 인출) 개시 나이 (개시 전에는 세후 배당금 재투자)
          principalWithdrawalMode: "none", // 'none'(배당만 수령) | 'fixed'(매월 정액 지분 매도) | 'rate'(매년 잔액 일정비율 매도)
          fixedMonthlySell: 0.5, // 월 정액 지분 매도액 (백만원)
          sellRate: 3.0, // 연 정률 지분 매도 비율 (%)
          foreignStockRatio: 40,
          cifMode: "manual", // "manual"(직접 설정) | "auto"(목표 생활비 자동조절) // 해외주식 비중 (%, 매도차익 250만원 공제 후 22% 양도세 반영용)
        },
        // 6-1. ISA (개인종합자산관리계좌): 만기마다 이익 정산(비과세 한도 + 초과분 9.9% 분리과세) 후 연금계좌 이전/인출/재가입
        isa: {
          enabled: false,
          currentBalance: 0, // 현재 평가액 (백만원)
          currentPrincipalRatio: 100, // 평가액 중 납입 원금 비중 (%)
          monthlyContrib: 1.5, // 월 납입액 (백만원)
          contribEndAge: 58, // 납입 종료 나이
          annualLimit: 20.0, // 연 납입한도 (백만원 = 2,000만원)
          totalLimit: 100.0, // 총 납입한도 (백만원 = 1억원)
          returnRate: 4.0, // 연 수익률(자본, %)
          dividendRate: 1.0, // 연 배당·분배 수익률(계좌 내 재투자, %)
          maturityYears: 3, // 첫 만기까지 남은 기간(년)
          termYears: 3, // 이후 재가입 주기(의무 가입기간, 년)
          exemptLimit: 2.0, // 비과세 한도 (백만원: 일반형 2.0, 서민형 4.0)
          transferRatio: 100, // 만기 자금 중 연금저축으로 이전하는 비율 (%)
          withdrawRatio: 0, // 만기 자금 중 현금으로 인출하는 비율 (%), 나머지는 재가입
          cifMode: "manual",
        },
        // 7. 거주주택 (주택연금화 옵션)
        housing: {
          enabled: true,
          currentMarketPrice: 850.0, // 현재 주택 시세 (8억 5,000만원)
          officialPriceRatio: 69.0, // 시세 대비 공시가격 비율 (%)
          priceGrowthRate: 2.0, // 주택가격 연평균 상승률 (%)
          useReverseMortgage: true, // 주택연금(역모기지) 가입 여부
          rmStartAge: 70, // 주택연금 개시 나이 (55세 이상)
          rmCalcMode: "auto", // 'auto'(주금공 연령·주택가격 지급률표 자동계산) | 'manual'(직접 입력)
          rmManualMonthly: 1.8, // 직접 입력 시 월 수령액 (백만원)
          rmLoanRate: 4.5, // 주택연금 대출잔액 누적 금리+연보증료 (%/년)
          rmInitialFeeRate: 1.5, // 가입 시 초기보증료 (주택가격 대비 %)
          // 주택 매각(다운사이징·월세 전환): age 해 초에 매각해 순수령액을 주식 투자 계좌에 넣고, 이사 후 주택가격은 매각가의 newPriceRatio %(0이면 월세 전환).
          // 거래비용은 매각가의 costRate %, depositRatio는 매각가 대비 월세 보증금 % (보증금은 묶인 돈이라 현금에서 빼며 반환은 이벤트로 따로 입력).
          // 주택연금에 이미 가입한 뒤에는 적용하지 않습니다. 월세는 생애 이벤트(반복 지출)로 따로 넣으세요.
          sale: { enabled: false, age: 70, newPriceRatio: 60, costRate: 3, depositRatio: 0 },
        },
      },
    };
  }

  // 기본 제공 추천 프리셋 샘플 (사용자가 바로 비교해볼 수 있는 시나리오)
  function getSamplePresets() {
    const standard = createDefaultState();

    const dividendFocus = createDefaultState();
    dividendFocus.meta.title = "배당·사적연금 중심 조기은퇴 플랜 (56세 은퇴)";
    dividendFocus.assets.dcPension.contribEndAge = 56;
    dividendFocus.assets.dcPension.startAge = 56;
    dividendFocus.assets.irp.contribEndAge = 56;
    dividendFocus.assets.irp.startAge = 56;
    dividendFocus.assets.pensionSavings.contribEndAge = 56;
    dividendFocus.assets.pensionSavings.startAge = 56;
    dividendFocus.assets.stockPortfolio.currentBalance = 400.0;
    dividendFocus.assets.stockPortfolio.dividendRate = 4.8;
    dividendFocus.assets.stockPortfolio.startAge = 56;
    dividendFocus.assets.housing.useReverseMortgage = false;

    const reverseMortgageFocus = createDefaultState();
    reverseMortgageFocus.meta.title = "국민연금 연기 + 주택연금 극대화 플랜";
    reverseMortgageFocus.assets.nationalPension.startAge = 68;
    reverseMortgageFocus.assets.housing.useReverseMortgage = true;
    reverseMortgageFocus.assets.housing.rmStartAge = 65;
    reverseMortgageFocus.assets.stockPortfolio.principalWithdrawalMode = "rate";
    reverseMortgageFocus.assets.stockPortfolio.sellRate = 2.5;

    return [
      {
        name: "1. 표준 균형 은퇴 플랜 (기본)",
        description: "60세 사적연금·주식배당 개시 → 65세 국민연금 → 70세 주택연금 단계별 파이프라인",
        updatedAt: "2026-11-13T20:00:00",
        state: standard,
      },
      {
        name: "2. 배당·연금 조기은퇴 플랜 (56세)",
        description: "56세 조기은퇴 후 고배당 포트폴리오와 연금저축/IRP를 즉시 개시하는 시나리오",
        updatedAt: "2026-11-13T20:00:00",
        state: dividendFocus,
      },
      {
        name: "3. 연기연금 + 주택연금 극대화 플랜",
        description: "국민연금을 68세로 연기(+21.6% 증액)하고 65세부터 주택연금(비과세)을 적극 활용하는 절세 플랜",
        updatedAt: "2026-11-13T20:00:00",
        state: reverseMortgageFocus,
      },
    ];
  }

  /**
   * 한국주택금융공사(HF) 일반주택 종신지급방식(정액형) 연령별 월지급률 근사 테이블
   * (주택가격 1억원당 월 지급액(백만원 단위): 예: 60세 = 0.195 (19.5만원/1억), 70세 = 0.296 (29.6만원/1억), 80세 = 0.462 (46.2만원/1억))
   */
  const HF_RM_FACTOR_PER_100M = {
    55: 0.152,
    60: 0.195,
    65: 0.240,
    70: 0.298,
    75: 0.372,
    80: 0.468,
    85: 0.585,
    90: 0.720,
  };

  function estimateReverseMortgageMonthly(age, housePriceAtStart) {
    const clampedAge = Math.max(55, Math.min(90, age));
    const ages = [55, 60, 65, 70, 75, 80, 85, 90];
    let lower = 55;
    let upper = 90;
    for (let i = 0; i < ages.length - 1; i++) {
      if (clampedAge >= ages[i] && clampedAge <= ages[i + 1]) {
        lower = ages[i];
        upper = ages[i + 1];
        break;
      }
    }
    const ratio = upper === lower ? 0 : (clampedAge - lower) / (upper - lower);
    const factor =
      HF_RM_FACTOR_PER_100M[lower] +
      ratio * (HF_RM_FACTOR_PER_100M[upper] - HF_RM_FACTOR_PER_100M[lower]);

    // 주금공 산정 시 총 대출한도(시세 약 12억 상한 기준 반영)
    const effectiveHousePrice = Math.min(housePriceAtStart, 1200.0);
    return (effectiveHousePrice / 100.0) * factor;
  }

  /**
   * 연금소득공제 계산 (단위: 백만원)
   * - 350만원(3.5) 이하: 전액
   * - 350~700만원(7.0): 350만 + 초과분 40%
   * - 700~1400만원(14.0): 490만 + 초과분 20%
   * - 1400만원 초과: 630만 + 초과분 10% (최대 900만원(9.0) 한도)
   */
  function calcPensionIncomeDeduction(grossPensionIncome) {
    if (grossPensionIncome <= 0) return 0;
    if (grossPensionIncome <= 3.5) return grossPensionIncome;
    if (grossPensionIncome <= 7.0) return 3.5 + (grossPensionIncome - 3.5) * 0.4;
    if (grossPensionIncome <= 14.0) return 4.9 + (grossPensionIncome - 7.0) * 0.2;
    return Math.min(9.0, 6.3 + (grossPensionIncome - 14.0) * 0.1);
  }

  /**
   * 종합소득세 기본세율 산출 (과세표준 단위: 백만원, 지방소득세 10% 별도 가산 전 국세 기준)
   * 2024~2026 현행 소득세 과세표준 구간:
   * - 14.0 이하: 6%
   * - 14.0 ~ 50.0: 15% (누진공제 1.26)
   * - 50.0 ~ 88.0: 24% (누진공제 5.76)
   * - 88.0 ~ 150.0: 35% (누진공제 15.44)
   * - 150.0 ~ 300.0: 38% (누진공제 19.94)
   * - 300.0 ~ 500.0: 40% (누진공제 25.94)
   * - 500.0 ~ 1000.0: 42% (누진공제 35.94)
   * - 1000.0 초과: 45% (누진공제 65.94)
   */
  function calcProgressiveNationalIncomeTax(taxBase) {
    if (taxBase <= 0) return 0;
    if (taxBase <= 14.0) return taxBase * 0.06;
    if (taxBase <= 50.0) return taxBase * 0.15 - 1.26;
    if (taxBase <= 88.0) return taxBase * 0.24 - 5.76;
    if (taxBase <= 150.0) return taxBase * 0.35 - 15.44;
    if (taxBase <= 300.0) return taxBase * 0.38 - 19.94;
    if (taxBase <= 500.0) return taxBase * 0.40 - 25.94;
    if (taxBase <= 1000.0) return taxBase * 0.42 - 35.94;
    return taxBase * 0.45 - 65.94;
  }

  /**
   * 소득세법 제47조 근로소득공제
   * 연간 총급여(annualGross, 백만원) 기준
   */
  function calcEarnedIncomeDeduction(annualGross) {
    if (annualGross <= 0) return 0;
    if (annualGross <= 5.0) return annualGross * 0.7;
    if (annualGross <= 15.0) return 3.5 + (annualGross - 5.0) * 0.4;
    if (annualGross <= 45.0) return 7.5 + (annualGross - 15.0) * 0.15;
    if (annualGross <= 100.0) return 12.0 + (annualGross - 45.0) * 0.05;
    return Math.min(20.0, 14.75 + (annualGross - 100.0) * 0.02); // 법정 한도 2,000만원
  }

  /**
   * 근로소득의 월 4대보험(근로자부담분) 및 근로소득세/지방소득세 산출
   * grossMonthly: 세전 월 급여 (백만원)
   */
  function calcEarnedIncomeMonthly(grossMonthly, personalDeduction = 1.5, rates = null) {
    const R = rates || TR().get(TR().latest);
    const nhisPct = R.nhisRate !== undefined ? R.nhisRate : 7.09;
    const ltciPct = R.ltciRateOfNhis !== undefined ? R.ltciRateOfNhis : 12.95;
    const npPct = R.npEmployeeRate !== undefined ? R.npEmployeeRate : 4.5;
    const npCap = R.npMonthlyCap !== undefined ? R.npMonthlyCap : 6.17;
    if (grossMonthly <= 0) {
      return {
        grossMonthly: 0,
        netMonthly: 0,
        fourMajorTotal: 0,
        taxMonthly: 0,
        pensionPart: 0,
        healthPart: 0,
        ltciPart: 0,
        employPart: 0,
        incomeTax: 0,
        localTax: 0,
      };
    }
    const annualGross = grossMonthly * 12.0;

    // 1) 4대보험 (근로자 부담분)
    // 국민연금: 근로자 부담률 (기준소득월액 상한액 반영)
    const pensionPart = Math.min(grossMonthly, npCap) * (npPct / 100.0);
    // 건강보험: 보험료율의 절반(근로자 부담)
    const healthPart = grossMonthly * (nhisPct / 2 / 100.0);
    // 노인장기요양보험: 건보료의 일정 비율
    const ltciPart = healthPart * (ltciPct / 100.0);
    // 고용보험: 0.9%
    const employPart = grossMonthly * 0.009;
    const fourMajorTotal = pensionPart + healthPart + ltciPart + employPart;

    // 2) 근로소득세 계산
    const deduction = calcEarnedIncomeDeduction(annualGross);
    const earnedIncomeAmount = Math.max(0, annualGross - deduction);
    const taxBase = Math.max(0, earnedIncomeAmount - personalDeduction);
    let baseTax = calcProgressiveNationalIncomeTax(taxBase);

    // 근로소득 세액공제 (산출세액 130만원 이하 55%, 초과 30% 감면, 한도 최대 74만원)
    let taxCredit = 0;
    if (baseTax <= 1.3) {
      taxCredit = baseTax * 0.55;
    } else {
      taxCredit = 1.3 * 0.55 + (baseTax - 1.3) * 0.3;
    }
    // 한도(소득세법 제59조): 총급여 3,300만원 이하 74만원, 7,000만원 이하 74만원-(총급여-3,300만원)×0.8%(최소 66만원),
    // 1.2억원 이하 66만원-(총급여-7,000만원)×1/2(최소 50만원), 초과 시 50만원-(총급여-1.2억원)×1/2(최소 20만원)
    let creditCap;
    if (annualGross <= 33.0) creditCap = 0.74;
    else if (annualGross <= 70.0) creditCap = Math.max(0.66, 0.74 - (annualGross - 33.0) * 0.008);
    else if (annualGross <= 120.0) creditCap = Math.max(0.5, 0.66 - (annualGross - 70.0) * 0.5);
    else creditCap = Math.max(0.2, 0.5 - (annualGross - 120.0) * 0.5);
    taxCredit = Math.min(taxCredit, creditCap);

    const nationalTax = Math.max(0, baseTax - taxCredit);
    const localTax = nationalTax * 0.1; // 지방소득세 10%
    const annualTax = nationalTax + localTax;
    const taxMonthly = annualTax / 12.0;

    const netMonthly = Math.max(0, grossMonthly - fourMajorTotal - taxMonthly);

    return {
      grossMonthly,
      netMonthly,
      fourMajorTotal,
      taxMonthly,
      pensionPart,
      healthPart,
      ltciPart,
      employPart,
      incomeTax: nationalTax / 12.0,
      localTax: localTax / 12.0,
    };
  }

  /**
   * 지역가입자 건강보험 재산등급별 점수 산정 (단위: 백만원)
   * 주택 과세표준 = 시세 × 공시가격비율 × 공정시장가액비율(60%)
   * 2024.02 개편 기준 재산 기본공제 1억원(100백만원) 차감 후 잔여 과표 기준 점수 부여
   */
  // 재산보험료 부과점수표 (국민건강보험법 시행령 별표 4, 2024.5.7 개정 기준 60등급).
  // maxBase: 재산 과세표준에서 기본공제 1억원을 뺀 금액의 상한(백만원). 출처는 공단 점수표를 인용한 2차 자료 2곳의 일치값이며,
  // 공단 공식 점수표로 재확인이 필요합니다.
  const NHIS_PROPERTY_BRACKETS = [
    { maxBase: 4.5, points: 22 },
    { maxBase: 9.0, points: 44 },
    { maxBase: 13.5, points: 66 },
    { maxBase: 18.0, points: 97 },
    { maxBase: 22.5, points: 122 },
    { maxBase: 27.0, points: 146 },
    { maxBase: 31.5, points: 171 },
    { maxBase: 36.0, points: 195 },
    { maxBase: 40.5, points: 219 },
    { maxBase: 45.0, points: 244 },
    { maxBase: 50.2, points: 268 },
    { maxBase: 55.9, points: 294 },
    { maxBase: 62.2, points: 320 },
    { maxBase: 69.3, points: 344 },
    { maxBase: 77.1, points: 365 },
    { maxBase: 85.9, points: 386 },
    { maxBase: 95.7, points: 412 },
    { maxBase: 107.0, points: 439 },
    { maxBase: 119.0, points: 465 },
    { maxBase: 133.0, points: 490 },
    { maxBase: 148.0, points: 516 },
    { maxBase: 164.0, points: 535 },
    { maxBase: 183.0, points: 559 },
    { maxBase: 204.0, points: 586 },
    { maxBase: 227.0, points: 611 },
    { maxBase: 253.0, points: 637 },
    { maxBase: 281.0, points: 659 },
    { maxBase: 313.0, points: 681 },
    { maxBase: 349.0, points: 706 },
    { maxBase: 388.0, points: 731 },
    { maxBase: 432.0, points: 757 },
    { maxBase: 481.0, points: 785 },
    { maxBase: 536.0, points: 812 },
    { maxBase: 597.0, points: 841 },
    { maxBase: 665.0, points: 881 },
    { maxBase: 740.0, points: 921 },
    { maxBase: 824.0, points: 961 },
    { maxBase: 918.0, points: 1001 },
    { maxBase: 1030.0, points: 1041 },
    { maxBase: 1140.0, points: 1091 },
    { maxBase: 1270.0, points: 1141 },
    { maxBase: 1420.0, points: 1191 },
    { maxBase: 1580.0, points: 1241 },
    { maxBase: 1760.0, points: 1291 },
    { maxBase: 1960.0, points: 1341 },
    { maxBase: 2180.0, points: 1391 },
    { maxBase: 2420.0, points: 1451 },
    { maxBase: 2700.0, points: 1511 },
    { maxBase: 3000.0, points: 1571 },
    { maxBase: 3300.0, points: 1641 },
    { maxBase: 3630.0, points: 1711 },
    { maxBase: 3993.0, points: 1781 },
    { maxBase: 4392.3, points: 1851 },
    { maxBase: 4831.53, points: 1921 },
    { maxBase: 5314.68, points: 1991 },
    { maxBase: 5846.15, points: 2061 },
    { maxBase: 6430.77, points: 2131 },
    { maxBase: 7073.85, points: 2201 },
    { maxBase: 7781.24, points: 2271 },
    { maxBase: Infinity, points: 2341 },
  ];

  function calcNhisPropertyMonthly(marketPrice, officialPriceRatio, pointValue = 208.4) {
    if (marketPrice <= 0) return 0;
    const officialPrice = marketPrice * (officialPriceRatio / 100.0);
    // 건보료 재산과표는 지방세법상 재산세 과세표준(공시가격 × 60%) 적용 후 1억원(100.0 백만원) 기본공제
    const propertyTaxBase = officialPrice * 0.6;
    const netBase = Math.max(0, propertyTaxBase - 100.0);
    if (netBase <= 0) return 0;

    let points = 22;
    for (const b of NHIS_PROPERTY_BRACKETS) {
      if (netBase <= b.maxBase) {
        points = b.points;
        break;
      }
    }
    // 점수당 금액(원) -> 백만원 단위로 변환 (points * 금액 / 1,000,000)
    return (points * pointValue) / 1000000.0;
  }

  /**
   * 1세대 1주택 보유 재산세(지방교육세 20% + 도시지역분 0.14% 포함) 연간 세액 계산 -> 월 환산 (백만원)
   */
  function calcMonthlyHousingPropertyTax(marketPrice, officialPriceRatio) {
    if (marketPrice <= 0) return 0;
    const officialPrice = marketPrice * (officialPriceRatio / 100.0);
    // 1세대 1주택 공정시장가액비율 약 45% 적용
    const taxBase = officialPrice * 0.45;
    if (taxBase <= 0) return 0;

    // 공시가격 9억 이하 1세대 1주택 특례세율 (0.05% ~ 0.35%), 초과 시 일반세율(0.1% ~ 0.4%)
    let baseTax = 0;
    if (officialPrice <= 900.0) {
      if (taxBase <= 60.0) baseTax = taxBase * 0.0005;
      else if (taxBase <= 150.0) baseTax = 0.03 + (taxBase - 60.0) * 0.001;
      else if (taxBase <= 300.0) baseTax = 0.12 + (taxBase - 150.0) * 0.002;
      else baseTax = 0.42 + (taxBase - 300.0) * 0.0035;
    } else {
      if (taxBase <= 60.0) baseTax = taxBase * 0.001;
      else if (taxBase <= 150.0) baseTax = 0.06 + (taxBase - 60.0) * 0.0015;
      else if (taxBase <= 300.0) baseTax = 0.195 + (taxBase - 150.0) * 0.0025;
      else baseTax = 0.57 + (taxBase - 300.0) * 0.004;
    }

    const localEduTax = baseTax * 0.2; // 지방교육세
    const urbanTax = taxBase * 0.0014; // 도시지역분
    const annualTotal = baseTax + localEduTax + urbanTax;
    return annualTotal / 12.0;
  }

  /**
   * 특정 계좌형 연금(DC, IRP, 연금저축, 개인연금)의 월 인출액 계산 헬퍼
   */
  function stepAccountAsset(params, age, monthInYear, inflationFactorFromStart, inflationFactorFromBase) {
    // params: { enabled, balance, contribEndAge, monthlyContrib, returnRate, dividendRate, startAge, withdrawalMode, payoutYears, fixedMonthly, inflateFixed, withdrawalRate, annualTargetPmt }
    if (!params.enabled) {
      return { cif: 0, endBalance: 0, annualTargetPmt: 0 };
    }

    let bal = params.balance;
    const totalAnnualReturn = (params.returnRate + (params.dividendRate || 0)) / 100.0;
    const monthlyRate = Math.pow(1 + Math.max(-0.99, totalAnnualReturn), 1 / 12) - 1;

    // 1) 개시 전이고 적립 종료 나이 미만이면 월 추가납입
    if (age < params.contribEndAge && age < params.startAge) {
      bal += params.monthlyContrib;
    }

    // 2) 당월 운용수익(자본+배당) 반영
    const monthlyGain = bal * monthlyRate;
    bal += monthlyGain;

    // 3) 인출(개시 나이 이상)
    let cif = 0;
    let updatedAnnualPmt = params.annualTargetPmt || 0;

    if (age >= params.startAge && bal > 0.0001) {
      const mode = params.withdrawalMode;
      if (mode === "period") {
        // 매년 첫 달(monthInYear === 0) 또는 아직 PMT가 없으면 잔여 개월수 기준 원리금균등 인출액 재산정
        const remainingYears = Math.max(0, params.startAge + params.payoutYears - age);
        const remainingMonths = remainingYears * 12 - monthInYear;
        if (remainingMonths <= 0) {
          cif = 0;
        } else if (remainingMonths === 1) {
          cif = bal;
        } else {
          if (Math.abs(monthlyRate) < 1e-7) {
            cif = bal / remainingMonths;
          } else {
            cif =
              (bal * monthlyRate) /
              (1 - Math.pow(1 + monthlyRate, -remainingMonths));
          }
        }
      } else if (mode === "fixed") {
        const target = params.inflateFixed
          ? params.fixedMonthly * inflationFactorFromBase
          : params.fixedMonthly;
        cif = Math.min(bal, target);
      } else if (mode === "rate") {
        if (monthInYear === 0 || updatedAnnualPmt <= 0) {
          updatedAnnualPmt = bal * (params.withdrawalRate / 100.0);
        }
        cif = Math.min(bal, updatedAnnualPmt / 12.0);
      } else if (mode === "income_only") {
        // 당월 발생한 운용+배당수익만 인출하여 원금 보존
        cif = Math.max(0, Math.min(bal, monthlyGain));
      }

      cif = Math.max(0, Math.min(bal, cif));
      bal = Math.max(0, bal - cif);
    }

    return {
      cif,
      endBalance: bal,
      annualTargetPmt: updatedAnnualPmt,
    };
  }

  /**
   * 연간 세금 및 건강보험료 정밀 산출
   */
  function calculateAnnualTaxesAndNhis(yearCtx, taxConfig) {
    const {
      age,
      salaryAnnualGross, // 근로소득 세전 총액
      salaryTaxAnnual, // 근로소득세 및 지방소득세 연간액
      salaryFourMajorAnnual, // 직장 4대보험 연간액
      isEmployed, // 직장 근무 여부 (직장가입자 건강보험 적용)
      npAnnual, // 국민연금 연간 수령액
      npTaxableAnnual, // 국민연금 과세대상 연금소득
      dcAnnual, // DC 총 수령액
      dcSeveranceWithinLimit, // DC 한도 내 이연퇴직소득
      dcSeveranceOverLimit, // DC 한도 초과 이연퇴직소득 (감면 없음 100%)
      dcTaxableWithinLimit, // DC 한도 내 사적연금 과세분 (저율 연금소득세)
      dcTaxableOverLimit, // DC 한도 초과 사적연금 과세분 (기타소득세 16.5% 분리과세)
      dcYearsSinceStart,
      dcEffSevRate,
      irpAnnual,
      irpSeveranceWithinLimit,
      irpSeveranceOverLimit,
      irpTaxableWithinLimit,
      irpTaxableOverLimit,
      irpYearsSinceStart,
      irpEffSevRate,
      psAnnual, // 연금저축 총 수령액
      psTaxableWithinLimit, // 연금저축 한도 내 과세분 (저율 연금소득세)
      psTaxableOverLimit, // 연금저축 한도 초과 과세분 (기타소득세 16.5% 분리과세)
      privAnnual, // 개인연금 총 수령액
      privTaxableAnnual, // 개인연금 과세분 (비과세 체크 시 0)
      stockDividendAnnual, // 주식 배당금 총액 (세전)
      stockSellGainForeignAnnual, // 해외주식 매도 실현차익
      houseMarketPrice,
      houseOfficialRatio,
    } = yearCtx;

    // 1. 퇴직소득세 계산 (한도 내는 30~40% 감면, 한도 초과는 감면 없이 100% 과세)
    const dcReductionFactor = dcYearsSinceStart <= 10 ? 0.7 : 0.6;
    const irpReductionFactor = irpYearsSinceStart <= 10 ? 0.7 : 0.6;
    const severanceTaxAnnual =
      (dcSeveranceWithinLimit * dcReductionFactor + dcSeveranceOverLimit * 1.0) * (dcEffSevRate / 100.0) +
      (irpSeveranceWithinLimit * irpReductionFactor + irpSeveranceOverLimit * 1.0) * (irpEffSevRate / 100.0);

    // 2. 한도 초과분(연금외수령) 기타소득세 16.5% 분리과세 (사적연금 1500만원 종합과세 한도 제외)
    const penaltyOtherIncomeTaxAnnual =
      (dcTaxableOverLimit + irpTaxableOverLimit + psTaxableOverLimit) * 0.165;

    // 3. 연금수령 한도 내 사적연금 과세대상 합계 (저율 연금소득세 / 1500만 초과 판단 대상)
    const privatePensionTaxableTotal =
      dcTaxableWithinLimit +
      irpTaxableWithinLimit +
      psTaxableWithinLimit +
      privTaxableAnnual;

    // 연령별 저율 연금소득세율 (지방소득세 포함: 55~69세 5.5%, 70~79세 4.4%, 80세 이상 3.3%)
    let lowPensionTaxRate = 0.055;
    if (age >= 80) lowPensionTaxRate = 0.033;
    else if (age >= 70) lowPensionTaxRate = 0.044;

    // 3. 인적공제 계산 (본인 150만원 + 배우자 150만원 + 부양가족 1인당 150만원 + 경로우대 70세 이상 100만원)
    let personalDeduction = 1.5;
    if (taxConfig.hasSpouseDeduction) personalDeduction += 1.5;
    personalDeduction += (taxConfig.extraDependents || 0) * 1.5;
    if (age >= 70) personalDeduction += 1.0; // 경로우대 추가공제 100만원

    // 4. 금융소득(배당금) 과세 구분
    // - 연 2,000만원(20.0 백만원) 이하: 15.4% 분리과세 종결
    // - 연 2,000만원 초과: 2,000만원까지는 15.4%, 초과분은 종합소득 과세표준에 합산 (비교과세 적용)
    const dividendWithholdingBase = Math.min(20.0, stockDividendAnnual);
    const dividendExcess = Math.max(0, stockDividendAnnual - 20.0);

    // 헬퍼: 특정 종합과세 대상 연금소득(compPension)에 대해 총 소득세(공적연금+배당초과분+해당연금) 계산
    function computeComprehensiveTaxBundle(compPensionIncome) {
      const pensionDeduction = calcPensionIncomeDeduction(compPensionIncome);
      const netPensionIncome = Math.max(0, compPensionIncome - pensionDeduction);

      // 배당 초과분 Gross-up (11% 가산 후 배당세액공제 반영 근사) 및 비교과세
      const compTaxBase = Math.max(
        0,
        netPensionIncome + dividendExcess - personalDeduction
      );
      let nationalTax = calcProgressiveNationalIncomeTax(compTaxBase);
      // 표준세액공제 7만원(0.07 백만원) 차감
      nationalTax = Math.max(0, nationalTax - 0.07);
      const compTotalWithLocal = nationalTax * 1.1; // 지방소득세 10% 가산

      // 배당 2,000만원 이하 원천징수세액 (15.4%)
      const divBaseTax = dividendWithholdingBase * 0.154;
      // 금융소득 비교과세: 종합과세 시 세액이 전체 배당금 × 15.4%보다 작을 수 없음
      const minDividendTax = stockDividendAnnual * 0.154;

      return Math.max(compTotalWithLocal + divBaseTax, minDividendTax);
    }

    let totalIncomeAndPensionTax = 0;
    let chosenPrivatePensionTaxRule = "1,500만원 이하 저율 분리과세";
    let taxSavedByOptimization = 0;

    if (privatePensionTaxableTotal <= 15.0001) {
      // 사적연금이 연 1,500만원 이하인 경우: 연령별 저율(3.3~5.5%) 분리과세 + 국민연금/배당 종합소득세
      const privateLowTax = privatePensionTaxableTotal * lowPensionTaxRate;
      const publicAndDivTax = computeComprehensiveTaxBundle(npTaxableAnnual);
      totalIncomeAndPensionTax = privateLowTax + publicAndDivTax;
      chosenPrivatePensionTaxRule = `연 1,500만원 이하 저율 분리과세 (${(
        lowPensionTaxRate * 100
      ).toFixed(1)}%)`;
    } else {
      // 사적연금이 연 1,500만원을 초과한 경우!
      // 옵션 A: 사적연금 전액 16.5% 분리과세 + (국민연금 + 배당초과분) 종합과세
      const taxOptionSeparate165 =
        privatePensionTaxableTotal * 0.165 +
        computeComprehensiveTaxBundle(npTaxableAnnual);

      // 옵션 B: (국민연금 + 사적연금 전액 + 배당초과분) 종합소득 합산과세
      const taxOptionComprehensive = computeComprehensiveTaxBundle(
        npTaxableAnnual + privatePensionTaxableTotal
      );

      const mode = taxConfig.privatePensionOver15MMode || "auto";
      if (mode === "separate_165") {
        totalIncomeAndPensionTax = taxOptionSeparate165;
        chosenPrivatePensionTaxRule = "16.5% 분리과세 (사용자 고정)";
      } else if (mode === "comprehensive") {
        totalIncomeAndPensionTax = taxOptionComprehensive;
        chosenPrivatePensionTaxRule = "종합소득 합산과세 (사용자 고정)";
      } else {
        if (taxOptionSeparate165 <= taxOptionComprehensive) {
          totalIncomeAndPensionTax = taxOptionSeparate165;
          taxSavedByOptimization = taxOptionComprehensive - taxOptionSeparate165;
          chosenPrivatePensionTaxRule = "16.5% 분리과세 자동선택 (유리)";
        } else {
          totalIncomeAndPensionTax = taxOptionComprehensive;
          taxSavedByOptimization = taxOptionSeparate165 - taxOptionComprehensive;
          chosenPrivatePensionTaxRule = "종합소득 합산과세 자동선택 (유리)";
        }
      }
    }

    // 5. 해외주식 양도소득세 (연 250만원 기본공제 후 22% 분리과세)
    const foreignStockCapGainTax =
      Math.max(0, stockSellGainForeignAnnual - 2.5) * 0.22;

    // 총 연간 세금 합계 (근로소득세 + 퇴직소득세 + 한도초과 기타소득세 + 연금/배당/종합소득세 + 해외주식 양도세)
    const totalAnnualTax =
      (salaryTaxAnnual || 0) + severanceTaxAnnual + penaltyOtherIncomeTaxAnnual + totalIncomeAndPensionTax + foreignStockCapGainTax;

    // 6. 지역가입자 건강보험료 + 노인장기요양보험료 산출 (사용자 선택: 처음부터 지역가입자 기준)
    // - 소득 반영:
    //   ① 공적연금(국민연금): 총 수령액의 50% 반영
    //   ② 금융소득(주식배당): 연 1,000만원(10.0 백만원) 초과 시 전액(100%) 반영, 1,000만원 이하 0원
    //   ③ 사적연금: 옵션 활성화 시 50% 반영 (기본은 현행 실무대로 0원)
    const nhisPublicPensionIncome = npAnnual * 0.5;
    const nhisFinancialIncome =
      stockDividendAnnual > 10.0 ? stockDividendAnnual : 0;
    const nhisPrivatePensionIncome = taxConfig.includePrivatePensionInNHIS
      ? privatePensionTaxableTotal * 0.5
      : 0;

    const nhisAnnualAssessedIncome =
      nhisPublicPensionIncome + nhisFinancialIncome + nhisPrivatePensionIncome;

    const nhisRate = (taxConfig.nhisRate || TR().legacy.nhisRate) / 100.0;
    const ltciRate = (taxConfig.ltciRateOfNhis || TR().legacy.ltciRateOfNhis) / 100.0;

    // 연 소득 336만원(3.36 백만원) 이하 시 소득 최저보험료(기준 연도별, 2026년 월 20,160원) 적용
    let monthlyNhisIncomePart = 0;
    if (nhisAnnualAssessedIncome <= 3.36) {
      monthlyNhisIncomePart = TR().minPremium(taxConfig);
    } else {
      monthlyNhisIncomePart = (nhisAnnualAssessedIncome / 12.0) * nhisRate;
    }

    // 주택 재산 건보료 (월)
    const monthlyNhisPropertyPart = calcNhisPropertyMonthly(
      houseMarketPrice,
      houseOfficialRatio,
      taxConfig.nhisPointValue || TR().legacy.nhisPointValue
    );

    let monthlyBaseNhis = monthlyNhisIncomePart + monthlyNhisPropertyPart;
    let monthlyLtci = monthlyBaseNhis * ltciRate; // 노인장기요양보험료
    let totalMonthlyNhis = monthlyBaseNhis + monthlyLtci;

    // 직장 근무 중(isEmployed)이면 직장 4대보험(건보+요양+국민연금+고용)이 적용되므로 지역건보료 대신 직장 4대보험료 반영
    if (isEmployed && salaryFourMajorAnnual > 0) {
      totalMonthlyNhis = salaryFourMajorAnnual / 12.0;
      monthlyBaseNhis = totalMonthlyNhis / (1 + ltciRate);
      monthlyLtci = totalMonthlyNhis - monthlyBaseNhis;
    }

    // 7. 거주주택 보유 재산세 (월 환산, 옵션)
    const monthlyPropertyTax = taxConfig.includePropertyTaxInCost
      ? calcMonthlyHousingPropertyTax(houseMarketPrice, houseOfficialRatio)
      : 0;

    // 세부 세목별 연간 세액 breakdown 계산 (툴팁 표시용)
    const dcSevTaxAnnual = (dcSeveranceWithinLimit * dcReductionFactor + dcSeveranceOverLimit * 1.0) * (dcEffSevRate / 100.0);
    const irpSevTaxAnnual = (irpSeveranceWithinLimit * irpReductionFactor + irpSeveranceOverLimit * 1.0) * (irpEffSevRate / 100.0);
    const dcPenaltyTaxAnnual = dcTaxableOverLimit * 0.165;
    const irpPenaltyTaxAnnual = irpTaxableOverLimit * 0.165;
    const psPenaltyTaxAnnual = psTaxableOverLimit * 0.165;

    // 배당 원천징수 세액 (연 2,000만원 이하 15.4%)
    const stockDividendTaxAnnual = dividendWithholdingBase * 0.154;

    // 공적연금(국민연금) 세액
    const publicPensionTaxAnnual = computeComprehensiveTaxBundle(npTaxableAnnual) - (dividendWithholdingBase * 0.154);

    // 사적연금(한도 내) 연금소득세 또는 종합과세분
    const privatePensionTaxAnnual = Math.max(0, totalIncomeAndPensionTax - (publicPensionTaxAnnual + stockDividendTaxAnnual));

    // 사적연금 과세대상(DC 운용수익분, IRP 운용수익분, 연금저축 과세분, 과세 개인연금) 비율대로 연금소득세 안분
    const dcPensionIncomeTaxAnnual = privatePensionTaxableTotal > 0
      ? (dcTaxableWithinLimit / privatePensionTaxableTotal) * privatePensionTaxAnnual
      : 0;
    const irpPensionIncomeTaxAnnual = privatePensionTaxableTotal > 0
      ? (irpTaxableWithinLimit / privatePensionTaxableTotal) * privatePensionTaxAnnual
      : 0;
    const psPensionIncomeTaxAnnual = privatePensionTaxableTotal > 0
      ? (psTaxableWithinLimit / privatePensionTaxableTotal) * privatePensionTaxAnnual
      : 0;
    const privPensionIncomeTaxAnnual = privatePensionTaxableTotal > 0
      ? (privTaxableAnnual / privatePensionTaxableTotal) * privatePensionTaxAnnual
      : 0;

    return {
      monthlyTax: totalAnnualTax / 12.0,
      monthlySeveranceTax: severanceTaxAnnual / 12.0,
      monthlyPenaltyTax: penaltyOtherIncomeTaxAnnual / 12.0,
      monthlyIncomeAndPensionTax: totalIncomeAndPensionTax / 12.0,
      monthlyCapGainTax: foreignStockCapGainTax / 12.0,
      taxBreakdown: {
        salaryTax: (salaryTaxAnnual || 0) / 12.0,
        dcTotal: (dcSevTaxAnnual + dcPenaltyTaxAnnual + dcPensionIncomeTaxAnnual) / 12.0,
        dcSeverance: dcSevTaxAnnual / 12.0,
        dcPenalty: dcPenaltyTaxAnnual / 12.0,
        dcPensionTax: dcPensionIncomeTaxAnnual / 12.0,
        irpTotal: (irpSevTaxAnnual + irpPenaltyTaxAnnual + irpPensionIncomeTaxAnnual) / 12.0,
        irpSeverance: irpSevTaxAnnual / 12.0,
        irpPenalty: irpPenaltyTaxAnnual / 12.0,
        irpPensionTax: irpPensionIncomeTaxAnnual / 12.0,
        psTotal: (psPenaltyTaxAnnual + psPensionIncomeTaxAnnual) / 12.0,
        psPenalty: psPenaltyTaxAnnual / 12.0,
        psPensionTax: psPensionIncomeTaxAnnual / 12.0,
        npTax: Math.max(0, publicPensionTaxAnnual) / 12.0,
        stockDivTax: stockDividendTaxAnnual / 12.0,
        stockCapGainTax: foreignStockCapGainTax / 12.0,
        stockTotal: (stockDividendTaxAnnual + foreignStockCapGainTax) / 12.0,
        privatePensionLowTax: privPensionIncomeTaxAnnual / 12.0,
      },
      monthlyNhis: totalMonthlyNhis,
      monthlyNhisIncomePart: monthlyNhisIncomePart * (1 + ltciRate),
      monthlyNhisPropertyPart: monthlyNhisPropertyPart * (1 + ltciRate),
      monthlyPropertyTax,
      totalMonthlyCost:
        totalAnnualTax / 12.0 + totalMonthlyNhis + monthlyPropertyTax,
      chosenPrivatePensionTaxRule,
      taxSavedByOptimizationAnnual: taxSavedByOptimization,
      privatePensionTaxableTotalAnnual: privatePensionTaxableTotal,
    };
  }

  // =========================================================================
  // 시뮬레이션 코어 (연 단위 상태 스냅샷 + 목표 생활비 역산 솔버)
  // =========================================================================

  // ISA: 만기 이익 정산(초과분 분리과세, 지방소득세 포함 9.9%), 연금계좌 이전 시 이전금액의 10%(최대 300만원) 추가 세액공제
  const ISA_TAX_RATE = 0.099;
  const ISA_TRANSFER_CREDIT_RATE = 0.1;
  const ISA_TRANSFER_CREDIT_CAP = 3.0;

  // 생애 이벤트 지출 시 자금 출처 순서(일반 투자 → ISA → 연금저축 → IRP → DC). 연금계좌는 55세 이후에만 사용.
  const EVENT_FUNDING_ORDER = ["stock", "isa", "pensionSavings", "irp", "dcPension"];
  const EVENT_PENSION_MIN_AGE = 55;

  /**
   * 해당 나이의 이벤트를 상태 s에 적용합니다. (세금·수수료는 반영하지 않는 단순 모델)
   * - in: 일반 투자 계좌(꺼져 있으면 현금처럼 잔액만 보유)에 입금
   * - out: 출처 순서대로 인출, 모자라면 unfunded로 기록
   * infl: 해당 시점 물가 배율(현재가치 금액을 명목으로 환산)
   * 이벤트: { label, age, amount, kind, years?, fixed?, growth? } — years가 2 이상이면 매년 반복되고, growth(%)는 반복 시 매년 추가로 오르는 비율입니다.
   */
  function applyEvents(events, s, age, infl) {
    const res = { inNominal: 0, outNominal: 0, unfunded: 0, items: [] };
    if (!events || !events.length) return res;
    for (const ev of events) {
      if (!ev) continue;
      // years(기본 1): 시작 나이부터 매년 반복되는 이벤트(대출 상환·교육비·돌봄비 등). fixed: 물가 연동 없이 명목 금액 고정(대출 원리금)
      const start = Math.round(num(ev.age));
      const years = Math.max(1, Math.min(60, Math.round(num(ev.years, 1))));
      if (age < start || age >= start + years) continue;
      // growth: 시작 나이부터 매년 추가로 오르는 비율(%, 물가와 별도 — 보험료 인상 등). 기본 0
      const growth = Math.pow(1 + Math.max(-20, Math.min(30, num(ev.growth, 0))) / 100.0, age - start);
      const amt = Math.max(0, num(ev.amount)) * (ev.fixed ? 1 : infl) * growth;
      if (amt <= 0) continue;
      if (ev.kind === "in") {
        s.stock.bal += amt;
        s.stock.principal += amt;
        res.inNominal += amt;
        res.items.push({ label: ev.label || "수입", kind: "in", amount: amt });
      } else {
        let remain = amt;
        for (const src of EVENT_FUNDING_ORDER) {
          if (remain <= 1e-9) break;
          const box = src === "stock" ? s.stock : src === "isa" ? s.isa : s.acc[src];
          if (!box) continue;
          if ((src === "pensionSavings" || src === "irp" || src === "dcPension") && age < EVENT_PENSION_MIN_AGE) continue;
          const take = Math.min(remain, Math.max(0, box.bal));
          if (take <= 0) continue;
          const ratio = box.bal > 0 ? (box.bal - take) / box.bal : 0;
          if (box.principal !== undefined) box.principal *= ratio;
          box.bal -= take;
          remain -= take;
        }
        res.outNominal += amt - remain;
        res.unfunded += remain;
        res.items.push({ label: ev.label || "지출", kind: "out", amount: amt, unfunded: remain });
      }
    }
    return res;
  }

  const ACCOUNT_KEYS = ["dcPension", "irp", "pensionSavings", "privatePension"];
  const SHORT = {
    dcPension: "dc",
    irp: "irp",
    pensionSavings: "ps",
    privatePension: "priv",
    stockPortfolio: "stock",
  };
  const AUTO_CAPABLE = [
    "stockPortfolio",
    "pensionSavings",
    "irp",
    "dcPension",
    "privatePension",
  ];
  const AUTO_LABELS = {
    dcPension: "퇴직DC",
    irp: "IRP",
    pensionSavings: "연금저축",
    privatePension: "개인연금",
    stockPortfolio: "주식",
  };
  // 세법상 연금계좌(DC/IRP/연금저축)는 55세 이후 연금수령 가능
  const PENSION_ACCOUNT_MIN_AGE = {
    dcPension: 55,
    irp: 55,
    pensionSavings: 55,
    privatePension: 0,
  };

  // 구직급여(실업급여): 평균임금 일액의 60%. 1일 상·하한은 이직 연도별 값(taxrates.js의 UB 표, 단위 백만원)
  const UB_RATE = 0.6;

  /** 소정급여일수: 고용보험법 별표(50세 이상·장애인은 일수가 더 깁니다) */
  function unemploymentDays(age50Plus, insuredYears) {
    const y = Math.max(0, num(insuredYears));
    const tbl = age50Plus ? [120, 180, 210, 240, 270] : [120, 150, 180, 210, 240];
    return y < 1 ? tbl[0] : y < 3 ? tbl[1] : y < 5 ? tbl[2] : y < 10 ? tbl[3] : tbl[4];
  }

  /**
   * 실업급여 지급 계획. 시뮬레이션 월 인덱스(yIdx*12+m) → 지급액(백만원) 표를 만듭니다. 꺼져 있으면 null.
   * 단순화: 대기기간·구직활동 인정, 수급 중 재취업 신고 절차는 반영하지 않고, 월 30일 단위로 지급합니다.
   */
  function planUnemployment(un, simStartAge, baseYear) {
    if (!un || typeof un !== "object" || !un.enabled) return null;
    const startAge = Math.round(num(un.startAge, 55));
    const insured = Math.max(0, num(un.insuredYears, 0));
    const eligible = un.eligible !== false && insured >= 0.5; // 이직 전 18개월 중 피보험단위기간 180일 이상
    const out = { eligible, daily: 0, days: 0, total: 0, early: 0, payments: {}, startIdx: 0, rawDaily: 0, capped: "none", lump: 0 };
    if (!eligible) return out;
    const wageMonthly = Math.max(0, num(un.monthlyAvgWage, 0));
    const raw = (wageMonthly * 12 / 365) * UB_RATE;
    // 이직 연도 = 기준 연도 + (수급 시작 나이 − 시뮬레이션 시작 나이)
    const by = Number.isFinite(Number(baseYear)) && Number(baseYear) > 0 ? Number(baseYear) : TR().latest;
    const lim = TR().unemployment(by + (startAge - num(simStartAge, startAge)));
    out.year = lim.year; out.upper = lim.upper; out.lower = lim.lower; out.limitsPartial = lim.partial;
    out.rawDaily = raw;
    out.daily = Math.max(lim.lower, Math.min(lim.upper, raw));
    out.capped = raw > lim.upper ? "upper" : raw < lim.lower ? "lower" : "none";
    out.days = unemploymentDays(startAge >= 50, insured);
    const months = Math.ceil(out.days / 30);
    const startIdx = (startAge - simStartAge) * 12 + Math.max(0, Math.min(11, Math.round(num(un.startMonth, 1))));
    out.startIdx = startIdx;
    const early = Math.max(0, Math.min(11, Math.round(num(un.reemployMonths, 0))));
    out.early = early;
    const add = (idx, v) => { if (idx >= 0 && v > 0) out.payments[idx] = (out.payments[idx] || 0) + v; };
    if (early > 0 && early < months) {
      // 수급 중 재취업: 그때까지만 지급. 소정급여일수의 1/2 이상 남기고 재취업하면 남은 급여의 50%를 조기재취업수당으로 일시 지급
      for (let k = 0; k < early; k++) { add(startIdx + k, 30 * out.daily); out.total += 30 * out.daily; }
      const remainingDays = out.days - early * 30;
      if (remainingDays >= out.days / 2) {
        out.lump = remainingDays * out.daily * 0.5;
        add(startIdx + early, out.lump);
        out.total += out.lump;
      }
    } else {
      for (let k = 0; k < months; k++) {
        const d = k < months - 1 ? 30 : out.days - (months - 1) * 30;
        add(startIdx + k, d * out.daily);
        out.total += d * out.daily;
      }
    }
    return out;
  }

  const NHIS_CONT_MONTHS = 36;           // 임의계속가입 최대 기간

  /** 기초연금 설정 정리. 꺼져 있거나 금액이 0이면 null */
  function normalizeBasicPension(b) {
    if (!b || typeof b !== "object" || !b.enabled) return null;
    const monthly = Math.max(0, Math.min(2, num(b.monthly, 0)));
    if (monthly <= 0) return null;
    return { startAge: Math.max(55, Math.min(100, Math.round(num(b.startAge, 65)))), monthly, link: b.linkToInflation !== false };
  }

  /** 임의계속가입 설정 정리(범위 보정). 꺼져 있으면 null */
  function normalizeNhisContinue(c, simStartAge) {
    if (!c || typeof c !== "object" || !c.enabled) return null;
    const startAge = Math.round(num(c.startAge, 55));
    const startIdx = (startAge - simStartAge) * 12 + Math.max(0, Math.min(11, Math.round(num(c.startMonth, 1))));
    return {
      startIdx, endIdx: startIdx + NHIS_CONT_MONTHS,
      wage: Math.max(0, Math.min(100, num(c.monthlyAvgWage, 0))),
      burden: num(c.burdenPct, 50) >= 75 ? 1 : 0.5,
    };
  }

  /** 배우자 설정 정리(범위 보정). 꺼져 있으면 null */
  function normalizeSpouse(sp) {
    if (!sp || typeof sp !== "object" || !sp.enabled) return null;
    const np = sp.np && typeof sp.np === "object" ? sp.np : {};
    const wk = sp.work && typeof sp.work === "object" ? sp.work : {};
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return {
      ageDiff: clamp(Math.round(num(sp.ageDiff, -2)), -20, 20),
      npEnabled: np.enabled !== false,
      npStartAge: clamp(num(np.startAge, 65), 60, 70),
      npMonthly: clamp(num(np.monthlyAmountAtStart, 0), 0, 20),
      npInflation: np.linkToInflation !== false,
      npTaxable: clamp(num(np.taxableRatio, 90), 0, 100),
      work: { enabled: Boolean(wk.enabled), startAge: num(wk.startAge, 55), workYears: clamp(num(wk.workYears, 0), 0, 60), monthlyGrossSalary: clamp(num(wk.monthlyGrossSalary, 0), 0, 100) },
      nhisMode: sp.nhisMode === "dependent" ? "dependent" : "regional",
    };
  }

  /** 근로소득 구간 목록: 기본 구간(startAge·workYears·monthlyGrossSalary) + 추가 구간(phases). 비정상 값은 보정합니다. */
  function earnedSegments(ei) {
    const segs = [];
    if (!ei) return segs;
    if (num(ei.workYears) > 0) segs.push({ startAge: num(ei.startAge), years: num(ei.workYears), monthly: Math.max(0, num(ei.monthlyGrossSalary)), change: 0 });
    const ph = Array.isArray(ei.phases) ? ei.phases.slice(0, 10) : [];
    for (const p of ph) {
      if (!p || typeof p !== "object") continue;
      const years = Math.max(0, Math.min(60, num(p.years)));
      if (years <= 0) continue;
      segs.push({
        startAge: Math.max(0, Math.min(110, num(p.startAge))),
        years,
        monthly: Math.max(0, Math.min(100, num(p.monthlyGross))),
        change: Math.max(-30, Math.min(30, num(p.change))),
      });
    }
    return segs;
  }

  /** 해당 나이의 세전 월 근로소득(백만원)과 근무 중 여부. 구간이 겹치면 더하고 구간별 연 증감률을 구간 시작 나이부터 적용합니다. */
  function earnedGrossAt(ei, age) {
    if (!ei || !ei.enabled) return { gross: 0, employed: false };
    let gross = 0, employed = false;
    for (const sg of earnedSegments(ei)) {
      if (age >= sg.startAge && age < sg.startAge + sg.years) {
        employed = true;
        gross += sg.monthly * Math.pow(1 + sg.change / 100, age - sg.startAge);
      }
    }
    return { gross, employed };
  }

  function num(v, d = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  }

  function normalizeOrder(order) {
    const out = [];
    if (Array.isArray(order)) {
      for (const k of order) {
        if (AUTO_CAPABLE.includes(k) && !out.includes(k)) out.push(k);
      }
    }
    for (const k of AUTO_CAPABLE) if (!out.includes(k)) out.push(k);
    return out;
  }

  const DEFAULT_SPENDING = { enabled: false, activeUntilAge: 74, midUntilAge: 84, midRatio: 85, lateRatio: 80, healthStartAge: 75, healthMonthly: 0.5, healthExtraGrowth: 1.5 };

  /**
   * 해당 나이의 목표 월 금액(현재가치, 백만원).
   * 생활비 곡선이 꺼져 있으면 target.netMonthly 그대로, 켜져 있으면
   *   기본 생활비(target.netMonthly) × 나이대 비율 + 의료·돌봄비(시작 나이부터, 일반 물가보다 추가로 상승)
   */
  function spendingReal(target, age) {
    const base = num(target.netMonthly);
    const sp = Object.assign({}, DEFAULT_SPENDING, target.spending || {});
    if (!sp.enabled) return base;
    let ratio = 1;
    if (age > num(sp.midUntilAge)) ratio = num(sp.lateRatio, 80) / 100.0;
    else if (age > num(sp.activeUntilAge)) ratio = num(sp.midRatio, 85) / 100.0;
    let health = 0;
    if (age >= num(sp.healthStartAge) && num(sp.healthMonthly) > 0) {
      health = num(sp.healthMonthly) * Math.pow(1 + num(sp.healthExtraGrowth) / 100.0, age - num(sp.healthStartAge));
    }
    return base * ratio + health;
  }

  function normalizeTarget(state) {
    const def = createDefaultState().target;
    const t = Object.assign({}, def, state.target || {});
    t.priorityOrder = normalizeOrder(t.priorityOrder);
    return t;
  }

  function initSimState(assets) {
    const s = { acc: {}, stock: {}, house: {} };
    for (const key of ACCOUNT_KEYS) {
      const a = assets[key];
      s.acc[key] = {
        bal: a.enabled ? num(a.currentBalance) : 0,
        annualPmt: 0,
      };
    }
    const sp = assets.stockPortfolio;
    const sb = sp.enabled ? num(sp.currentBalance) : 0;
    s.stock = {
      bal: sb,
      principal: sb * (num(sp.currentPrincipalRatio, 75) / 100.0),
      annualSellTarget: 0,
    };
    const ia = assets.isa;
    const ib = ia && ia.enabled ? num(ia.currentBalance) : 0;
    const ip = ib * (num(ia && ia.currentPrincipalRatio, 100) / 100.0);
    s.isa = {
      bal: ib,
      principal: ip, // 현재 가입 주기의 원금(이익 계산 기준)
      contribTotal: ip, // 누적 납입 원금 (총 납입한도 판정)
      contribYear: 0,
      monthsLeft: Math.max(1, Math.round(num(ia && ia.maturityYears, 3) * 12)),
    };
    const hs = assets.housing;
    s.house = {
      price: hs.enabled ? num(hs.currentMarketPrice) : 0,
      lockedRm: null,
      loan: 0,
    };
    return s;
  }

  function cloneSimState(s) {
    return {
      acc: {
        dcPension: { ...s.acc.dcPension },
        irp: { ...s.acc.irp },
        pensionSavings: { ...s.acc.pensionSavings },
        privatePension: { ...s.acc.privatePension },
      },
      stock: { ...s.stock },
      isa: { ...s.isa },
      house: { ...s.house },
    };
  }

  // 계좌형 자산의 '직접 설정(고정)' 인출 로직
  function manualWithdrawal(a, st, age, m, mr, gain, infl) {
    const sa = num(a.startAge);
    let cif = 0;
    const mode = a.withdrawalMode;
    if (mode === "period") {
      const remainingYears = Math.max(0, sa + num(a.payoutYears, 20) - age);
      const remainingMonths = remainingYears * 12 - m;
      if (remainingMonths <= 0) cif = 0;
      else if (remainingMonths === 1) cif = st.bal;
      else if (Math.abs(mr) < 1e-7) cif = st.bal / remainingMonths;
      else cif = (st.bal * mr) / (1 - Math.pow(1 + mr, -remainingMonths));
    } else if (mode === "fixed") {
      const target = a.inflateFixed
        ? num(a.fixedMonthly) * infl
        : num(a.fixedMonthly);
      cif = target;
    } else if (mode === "rate") {
      if (m === 0 || st.annualPmt <= 0) {
        st.annualPmt = st.bal * (num(a.withdrawalRate) / 100.0);
      }
      cif = st.annualPmt / 12.0;
    } else if (mode === "income_only") {
      cif = Math.max(0, gain);
    }
    // 연 1,500만원 등 연간 수령 한도 캡 적용
    if (a.capAnnualLimit && num(a.maxAnnualPayout) > 0) {
      const maxMonthly = num(a.maxAnnualPayout, 15.0) / 12.0;
      cif = Math.min(cif, maxMonthly);
    }

    cif = Math.max(0, Math.min(st.bal, cif));
    st.bal = Math.max(0, st.bal - cif);
    return cif;
  }

  function sellStock(st, amt, sp, sums) {
    if (amt <= 0 || st.bal <= 0) return 0;
    const sell = Math.min(st.bal, amt);
    const gainRatio = Math.max(0, (st.bal - st.principal) / st.bal);
    st.bal = Math.max(0, st.bal - sell);
    st.principal = Math.max(0, st.principal - sell * (1 - gainRatio));
    const foreignRatio = num(sp.foreignStockRatio) / 100.0;
    sums.foreignGain += sell * gainRatio * foreignRatio;
    return sell;
  }

  /**
   * 1년(12개월) 시뮬레이션. s(상태)를 직접 변경합니다.
   * fill: { G: 월 추가 인출 목표액(세전), order: 자동조절 자산 우선순위 } 또는 null
   */
    /**
   * 소득세법 제20조의3 및 시행령 제40조의2: 연금수령한도 계산
   * 한도 = (과세기간 개시일 현재 평가액) / (11 - min(수령연차, 10)) * 120%
   * 11년차 이상부터는 한도 없음 (무제한)
   */
  function calcAnnualPensionLimit(startBalance, yearsSinceStart) {
    if (yearsSinceStart >= 11) return Infinity;
    const denom = Math.max(1, 11 - yearsSinceStart);
    return (startBalance / denom) * 1.2;
  }
function simulateYear(ctx, s, yIdx, fill) {
    const { assets, taxConfig, startAge, baseYear, inflationRate, targetEnabled } = ctx;
    // 몬테카를로용 연간 수익률 충격(소수, 예: -0.12). 없으면 0
    const shockZ = (ctx.shocks && ctx.shocks[yIdx]) || 0;
    const age = startAge + yIdx;
    const calendarYear = baseYear + yIdx;
    const ei = assets.earnedIncome;
    const np = assets.nationalPension;
    const sp = assets.stockPortfolio;
    const hs = assets.housing;

    // 퇴직DC 및 연금저축의 성장형/배당형 가중수익률 자동 산출
    if (assets.dcPension) {
      const gRatio = num(assets.dcPension.growthRatio, 60) / 100.0;
      const dRatio = num(assets.dcPension.dividendRatio, 40) / 100.0;
      const gRate = num(assets.dcPension.growthReturnRate, 5.0);
      const dRate = num(assets.dcPension.dividendReturnRate, 3.5);
      assets.dcPension.returnRate = gRatio * gRate;
      assets.dcPension.dividendRate = dRatio * dRate;
    }
    if (assets.pensionSavings) {
      const gRatio = num(assets.pensionSavings.growthRatio, 60) / 100.0;
      const dRatio = num(assets.pensionSavings.dividendRatio, 40) / 100.0;
      const gRate = num(assets.pensionSavings.growthReturnRate, 5.0);
      const dRate = num(assets.pensionSavings.dividendReturnRate, 3.5);
      assets.pensionSavings.returnRate = gRatio * gRate;
      assets.pensionSavings.dividendRate = dRatio * dRate;
    }

    // 근로소득 산출 (몇 년 동안 월 얼마)
    let salaryGrossMonthly = 0;
    let salaryNetMonthly = 0;
    let salaryTaxMonthly = 0;
    let salaryFourMajorMonthly = 0;
    let salaryCalcResult = null;
    const earnedAt = earnedGrossAt(ei, age);
    const isEmployed = earnedAt.employed;
    if (isEmployed) {
      salaryGrossMonthly = earnedAt.gross;
      salaryCalcResult = calcEarnedIncomeMonthly(salaryGrossMonthly, 1.5, taxConfig);
      salaryNetMonthly = salaryCalcResult.netMonthly;
      salaryTaxMonthly = salaryCalcResult.taxMonthly;
      salaryFourMajorMonthly = salaryCalcResult.fourMajorTotal;
    }

    const sums = {
      salaryGross: 0, salaryNet: 0, salaryTax: 0, salaryFourMajor: 0,
      np: 0, ui: 0, bp: 0, spNp: 0, spWork: 0, dc: 0, irp: 0, ps: 0, priv: 0,
      stockDiv: 0, stockSell: 0, foreignGain: 0, rm: 0,
      isa: 0, isaTax: 0, isaTransfer: 0, isaCredit: 0,
    };
    const fillTotals = {
      dcPension: 0, irp: 0, pensionSavings: 0, privatePension: 0, stockPortfolio: 0,
    };
    const manualTotals = {
      dcPension: 0, irp: 0, pensionSavings: 0, privatePension: 0,
    };

    // 연초 평가액 기록 및 연금수령연차 계산 (연금계좌 연금수령한도 산정용)
    const dcYearsSinceStart = Math.max(1, age - num(assets.dcPension.startAge) + 1);
    const irpYearsSinceStart = Math.max(1, age - num(assets.irp.startAge) + 1);
    const psYearsSinceStart = Math.max(1, age - num(assets.pensionSavings.startAge) + 1);

    const dcStartBal = s.acc.dcPension ? s.acc.dcPension.bal : 0;
    const irpStartBal = s.acc.irp ? s.acc.irp.bal : 0;
    const psStartBal = s.acc.pensionSavings ? s.acc.pensionSavings.bal : 0;

    const limits = {
      dcPension: age >= num(assets.dcPension.startAge) ? calcAnnualPensionLimit(dcStartBal, dcYearsSinceStart) : 0,
      irp: age >= num(assets.irp.startAge) ? (
        assets.irp.capAnnualLimit
          ? Math.min(calcAnnualPensionLimit(irpStartBal, irpYearsSinceStart), num(assets.irp.maxAnnualPayout, 15.0))
          : calcAnnualPensionLimit(irpStartBal, irpYearsSinceStart)
      ) : 0,
      pensionSavings: age >= num(assets.pensionSavings.startAge) ? (
        assets.pensionSavings.capAnnualLimit
          ? Math.min(calcAnnualPensionLimit(psStartBal, psYearsSinceStart), num(assets.pensionSavings.maxAnnualPayout, 15.0))
          : calcAnnualPensionLimit(psStartBal, psYearsSinceStart)
      ) : 0,
      privatePension: Infinity, // 개인연금(보험)은 세법상 연금계좌 수령한도 규정 없음
      stockPortfolio: Infinity,
    };

    // 주택연금 가입 시점: 월지급금 확정 + 초기보증료 대출잔액 반영
    if (
      hs.enabled && hs.useReverseMortgage &&
      age >= num(hs.rmStartAge) && s.house.lockedRm === null
    ) {
      s.house.lockedRm =
        hs.rmCalcMode === "manual"
          ? num(hs.rmManualMonthly)
          : estimateReverseMortgageMonthly(age, s.house.price);
      s.house.loan += s.house.price * (num(hs.rmInitialFeeRate, 1.5) / 100.0);
    }

    const months = [];
    let eventRes = null;
    let saleCash = 0;
    let npStoppedMonths = 0;

    for (let m = 0; m < 12; m++) {
      const monthIndex = yIdx * 12 + m;
      const infl = Math.pow(1 + inflationRate, monthIndex / 12.0);

      // 0) 생애 이벤트(연초): 일시 수입/지출을 자산 잔액에 반영
      if (m === 0) eventRes = applyEvents(ctx.events, s, age, infl);

      // 1) 국민연금
      let mNp = 0;
      if (np.enabled && age >= num(np.startAge)) {
        let baseMonthly = num(np.monthlyAmountAtStart);
        if (np.applyDeferralRule) {
          const diff = num(np.startAge) - num(np.baseAge, 65);
          if (diff < 0) baseMonthly *= Math.max(0.7, 1 + diff * 0.06);
          else if (diff > 0) baseMonthly *= 1 + Math.min(5, diff) * 0.072;
        }
        const g = np.linkToInflation ? inflationRate : num(np.customGrowthRate) / 100.0;
        mNp = baseMonthly * Math.pow(1 + g, yIdx + m / 12.0);
        // 조기 수령 중 소득이 기준을 넘으면 지급 정지(옵션)
        if (np.earlyIncomeStop && num(np.startAge) < num(np.baseAge, 65) && age < num(np.baseAge, 65) && salaryGrossMonthly > num(np.earlyIncomeLimit, 3.193511)) {
          mNp = 0;
          npStoppedMonths += 1;
        }
      }

      // 1-2) 배우자 소득(부부 합산 모드): 국민연금 + 근로소득(세전). 세금·보험료는 연 단위로 아래에서 반영
      let mSpNp = 0, mSpWork = 0;
      if (ctx.spouse) {
        const sp2 = ctx.spouse, sAge = age + sp2.ageDiff;
        if (sp2.npEnabled && sAge >= sp2.npStartAge) {
          mSpNp = sp2.npMonthly * Math.pow(1 + (sp2.npInflation ? inflationRate : 0), yIdx + m / 12.0);
        }
        const w = earnedGrossAt({ enabled: sp2.work.enabled, startAge: sp2.work.startAge, workYears: sp2.work.workYears, monthlyGrossSalary: sp2.work.monthlyGrossSalary, phases: [] }, sAge);
        mSpWork = w.gross;
      }

      // 1-2b) 기초연금: 비과세 현금 수입(세금·건강보험료에 반영하지 않음)
      let mBp = 0;
      if (ctx.bp && age >= ctx.bp.startAge) mBp = ctx.bp.monthly * Math.pow(1 + (ctx.bp.link ? inflationRate : 0), yIdx + m / 12.0);

      // 1-3) 실업급여(구직급여): 비과세 현금 수입. 세금·건강보험료에는 반영하지 않음
      const mUi = ctx.ui && ctx.ui.payments[monthIndex] ? ctx.ui.payments[monthIndex] : 0;

      // 2) 계좌형 연금 (DC / IRP / 연금저축 / 개인연금)
      const acc = { dc: 0, irp: 0, ps: 0, priv: 0 };
      for (const key of ACCOUNT_KEYS) {
        const a = assets[key];
        if (!a.enabled) continue;

        // 개인연금은 "몇 년 동안 월 얼마" 약관 확정 수령 방식
        if (key === "privatePension") {
          const sa = num(a.startAge);
          const py = num(a.payoutYears, 10);
          if (age >= sa && age < sa + py) {
            const privPmt = num(a.monthlyPayout || a.fixedMonthly || 1.0);
            acc.priv = privPmt;
            manualTotals.privatePension += privPmt;
          }
          continue;
        }

        const st = s.acc[key];
        const auto = targetEnabled && a.cifMode === "auto";
        const sa = num(a.startAge);
        const beta = a.growthRatio !== undefined ? num(a.growthRatio, 60) / 100.0 : 0.6; // 주식형 비중
        const totalRet = (num(a.returnRate) + num(a.dividendRate)) / 100.0 + shockZ * beta;
        const mr = Math.pow(1 + Math.max(-0.99, totalRet), 1 / 12) - 1;
        if (age < num(a.contribEndAge) && (auto || age < sa)) {
          st.bal += num(a.monthlyContrib);
        }
        const gain = st.bal * mr;
        st.bal += gain;
        if (!auto && age >= sa && st.bal > 1e-4) {
          const w = manualWithdrawal(a, st, age, m, mr, gain, infl);
          acc[SHORT[key]] = w;
          manualTotals[key] += w;
        }
      }

      // 연금저축과 IRP 인출액 합산 연간 1,500만원(월 1.25백만원) 절세 한도 적용
      const hasSharedLimit = Boolean(assets.irp.capAnnualLimit || assets.pensionSavings.capAnnualLimit);
      const maxMonthlyShared = 15.0 / 12.0; // 월 1.25백만원 (연간 1,500만원)
      if (hasSharedLimit && (acc.irp + acc.ps) > maxMonthlyShared) {
        const sumPsIrp = acc.irp + acc.ps;
        const scale = maxMonthlyShared / sumPsIrp;
        const diffIrp = acc.irp * (1 - scale);
        const diffPs = acc.ps * (1 - scale);
        acc.irp *= scale;
        acc.ps *= scale;
        s.acc.irp.bal += diffIrp;
        s.acc.pensionSavings.bal += diffPs;
        manualTotals.irp -= diffIrp;
        manualTotals.pensionSavings -= diffPs;
      }

      // 3) 주식투자액
      let mDiv = 0;
      let mSell = 0;
      if (sp.enabled) {
        const st = s.stock;
        const auto = targetEnabled && sp.cifMode === "auto";
        const sa = num(sp.startAge);
        const mPriceRate = Math.pow(Math.max(0.05, 1 + num(sp.priceReturnRate) / 100.0 + shockZ), 1 / 12) - 1;
        const mDivRate = num(sp.dividendRate) / 100.0 / 12.0;
        if (age < num(sp.contribEndAge) && (auto || age < sa)) {
          const c = num(sp.monthlyContrib);
          st.bal += c;
          st.principal += c;
        }
        st.bal *= 1 + mPriceRate;
        const rawDiv = st.bal * mDivRate;
        if (age < sa) {
          const re = rawDiv * (1 - 0.154);
          st.bal += re;
          st.principal += re;
        } else {
          mDiv = rawDiv;
          if (!auto && st.bal > 1e-4 && sp.principalWithdrawalMode !== "none") {
            let amt = 0;
            if (sp.principalWithdrawalMode === "fixed") {
              amt = num(sp.fixedMonthlySell);
            } else if (sp.principalWithdrawalMode === "rate") {
              if (m === 0 || st.annualSellTarget <= 0) {
                st.annualSellTarget = st.bal * (num(sp.sellRate) / 100.0);
              }
              amt = st.annualSellTarget / 12.0;
            }
            mSell += sellStock(st, amt, sp, sums);
          }
        }
      }

      // 3-1) ISA: 납입 → 계좌 내 운용(과세이연) → 만기 정산 → 연금저축 이전/현금 인출/재가입
      let mIsa = 0;
      const ia = assets.isa;
      if (ia && ia.enabled) {
        const st = s.isa;
        if (m === 0) st.contribYear = 0;
        if (age < num(ia.contribEndAge)) {
          const room = Math.max(0, num(ia.totalLimit, 100) - st.contribTotal);
          const yearRoom = Math.max(0, num(ia.annualLimit, 20) - st.contribYear);
          const c = Math.min(num(ia.monthlyContrib), room, yearRoom);
          if (c > 0) {
            st.bal += c;
            st.principal += c;
            st.contribTotal += c;
            st.contribYear += c;
          }
        }
        const totalRet = (num(ia.returnRate) + num(ia.dividendRate)) / 100.0 + shockZ * 0.6;
        st.bal *= Math.pow(1 + Math.max(-0.99, totalRet), 1 / 12);
        st.monthsLeft -= 1;
        if (st.monthsLeft <= 0) {
          // 만기 정산: 이익 중 비과세 한도 초과분에 9.9% 분리과세 (손실이면 과세 없음)
          const gain = st.bal - st.principal;
          const tax = Math.max(0, gain - num(ia.exemptLimit, 2)) * ISA_TAX_RATE;
          const proceeds = Math.max(0, st.bal - tax);
          const canTransfer = Boolean(assets.pensionSavings && assets.pensionSavings.enabled);
          let trRatio = canTransfer ? Math.max(0, Math.min(100, num(ia.transferRatio))) / 100.0 : 0;
          let wdRatio = Math.max(0, Math.min(100, num(ia.withdrawRatio))) / 100.0;
          if (trRatio + wdRatio > 1) wdRatio = 1 - trRatio;
          const transfer = proceeds * trRatio;
          const payout = proceeds * wdRatio;
          st.bal = proceeds - transfer - payout; // 남은 금액은 새 가입 주기로 재가입(원금 = 잔액)
          st.principal = st.bal;
          st.monthsLeft = Math.max(1, Math.round(num(ia.termYears, 3) * 12));
          if (transfer > 0) s.acc.pensionSavings.bal += transfer;
          mIsa = payout;
          sums.isaTax += tax;
          sums.isaTransfer += transfer;
          sums.isaCredit += transfer * ISA_TRANSFER_CREDIT_RATE;
        }
      }

      // 4-0) 주택 매각(다운사이징·월세 전환): 해당 나이 해 초(1월)에 한 번
      if (hs.enabled && hs.sale && hs.sale.enabled && m === 0 && age === Math.round(num(hs.sale.age)) && s.house.price > 0 && s.house.lockedRm === null && !s.house.sold) {
        const price = s.house.price;
        const newPrice = price * Math.max(0, Math.min(100, num(hs.sale.newPriceRatio, 60))) / 100.0;
        const proceeds = price * (1 - Math.max(0, Math.min(30, num(hs.sale.costRate, 3))) / 100.0);
        const deposit = price * Math.max(0, Math.min(100, num(hs.sale.depositRatio, 0))) / 100.0;
        const cash = Math.max(0, proceeds - newPrice - deposit);
        s.stock.bal += cash;
        s.stock.principal += cash;
        s.house.price = newPrice;
        s.house.sold = true;
        saleCash += cash;
      }

      // 4) 거주주택 + 주택연금 (대출잔액 누적: 지급액 + 이자/보증료)
      let mRm = 0;
      if (hs.enabled) {
        s.house.price *= Math.pow(1 + num(hs.priceGrowthRate) / 100.0, 1 / 12);
        if (hs.useReverseMortgage && age >= num(hs.rmStartAge)) {
          mRm = s.house.lockedRm || 0;
          const loanMr = Math.pow(1 + num(hs.rmLoanRate, 4.5) / 100.0, 1 / 12) - 1;
          s.house.loan = (s.house.loan + mRm) * (1 + loanMr);
        }
      }

      // 5) 목표 생활비 자동조절:
      // [균등 배분 및 절세 전략 반영]
      // 특정 계좌에서 초반 몇 개월에 몰아서 인출하고 이후 0원이 되는 현상을 방지하기 위해,
      // 각 계좌의 잔액과 연간 한도를 잔여 개월 수(remMonths = 12 - m)로 나눈 '월 균등 인출 상한액' 내에서만 인출하고
      // 부족분은 다음 우선순위 계좌에서 동일하게 월 균등 인출합니다.
      if (fill && fill.G > 0) {
        let rem = fill.G;
        const remMonths = Math.max(1, 12 - m);

        // 1단계: 각 계좌의 '연간 수령한도 및 잔액의 월 균등 배분액' 이내에서 먼저 인출 (페널티 및 월별 변동 방지)
        for (const key of fill.order) {
          if (rem <= 1e-9) break;
          const a = assets[key];
          if (!a.enabled || age < num(a.startAge)) continue;

          if (key === "stockPortfolio") {
            const evenMonthlyStock = s.stock.bal / remMonths;
            const want = Math.min(rem, evenMonthlyStock);
            const got = sellStock(s.stock, want, sp, sums);
            mSell += got;
            fillTotals[key] += got;
            rem -= got;
          } else {
            if (age < PENSION_ACCOUNT_MIN_AGE[key]) continue;
            const st = s.acc[key];
            // 당해 연도 누적 인출액 기준 잔여 한도
            const prevMonthsWithdrawn = sums[SHORT[key]] || 0;
            const thisMonthWithdrawn = acc[SHORT[key]] || 0;
            let remainingLimit = Math.max(0, limits[key] - prevMonthsWithdrawn - thisMonthWithdrawn);
            let evenMonthlyLimit = remainingLimit === Infinity
              ? st.bal / remMonths
              : Math.max(0, (limits[key] - prevMonthsWithdrawn) / remMonths - thisMonthWithdrawn);

            // 연금저축과 IRP는 합산 연간 1,500만원(월 125만원) 한도 공유:
            // 이전 달까지 인출된 합산액을 제외한 잔여 연간 공유한도를 잔여 개월수(remMonths)로 먼저 나누고,
            // 이번 달에 이미 인출된(acc.irp + acc.ps) 금액을 차감하여 1~12월 내내 매달 완벽히 동일한 인출액 유지!
            if ((key === "irp" || key === "pensionSavings") && hasSharedLimit) {
              const prevMonthsShared = sums.irp + sums.ps;
              const thisMonthAlreadyShared = acc.irp + acc.ps;
              const remainingSharedAnnual = Math.max(0, 15.0 - prevMonthsShared - thisMonthAlreadyShared);
              remainingLimit = Math.min(remainingLimit, remainingSharedAnnual);
              const evenMonthlySharedCap = Math.max(0, (15.0 - prevMonthsShared) / remMonths - thisMonthAlreadyShared);
              evenMonthlyLimit = Math.min(evenMonthlyLimit, evenMonthlySharedCap);
            }

            // 잔여 개월(remMonths) 동안 매월 똑같은 금액으로 나누어 인출하도록 월 상한 설정
            const evenMonthlyBal = st.bal / remMonths;
            const evenCap = Math.min(evenMonthlyLimit, evenMonthlyBal);

            const canWithdraw = Math.min(st.bal, rem, remainingLimit, evenCap);
            if (canWithdraw > 1e-7) {
              st.bal -= canWithdraw;
              acc[SHORT[key]] += canWithdraw;
              fillTotals[key] += canWithdraw;
              rem -= canWithdraw;
            }
          }
        }

        // 2단계: 한도 초과 인출 (1단계 후에도 부족액이 있을 경우, 절세한도 미적용 계좌에서 잔여 개월 균등 인출)
        if (rem > 1e-9) {
          for (const key of fill.order) {
            if (rem <= 1e-9) break;
            const a = assets[key];
            if (!a.enabled || age < num(a.startAge) || key === "stockPortfolio") continue;
            if (a.capAnnualLimit) continue; // 연 1500만원 등 절세 한도 설정 시 한도 초과 인출 제외
            if (age < PENSION_ACCOUNT_MIN_AGE[key]) continue;
            const st = s.acc[key];
            const evenMonthlyBal = st.bal / remMonths;
            const got = Math.min(st.bal, rem, evenMonthlyBal);
            if (got > 1e-7) {
              st.bal -= got;
              acc[SHORT[key]] += got;
              fillTotals[key] += got;
              rem -= got;
            }
          }
        }
      }

      sums.salaryGross += salaryGrossMonthly;
      sums.salaryNet += salaryNetMonthly;
      sums.salaryTax += salaryTaxMonthly;
      sums.salaryFourMajor += salaryFourMajorMonthly;
      sums.np += mNp;
      sums.ui += mUi;
      sums.bp += mBp;
      sums.spNp += mSpNp;
      sums.spWork += mSpWork;
      sums.dc += acc.dc;
      sums.irp += acc.irp;
      sums.ps += acc.ps;
      sums.priv += acc.priv;
      sums.stockDiv += mDiv;
      sums.stockSell += mSell;
      sums.rm += mRm;
      sums.isa += mIsa;

      // 개인연금은 확정 기간 월 지급 수령액(CIF)으로만 관리하며, 잔여 금융자산/순자산 원금 평가액에서는 제외
      const fin =
        s.acc.dcPension.bal + s.acc.irp.bal + s.acc.pensionSavings.bal + s.stock.bal + s.isa.bal;
      const houseEquity = Math.max(0, s.house.price - s.house.loan);

      months.push({
        age,
        year: calendarYear,
        month: m + 1,
        label: `${age}세 (${calendarYear}.${String(m + 1).padStart(2, "0")})`,
        inflationFactor: infl,
        salary: salaryGrossMonthly,
        salaryNet: salaryNetMonthly,
        np: mNp,
        dc: acc.dc,
        irp: acc.irp,
        ps: acc.ps,
        priv: acc.priv,
        stock: mDiv + mSell,
        stockDiv: mDiv,
        stockSell: mSell,
        housingRm: mRm,
        isa: mIsa,
        grossCif: salaryGrossMonthly + mNp + mUi + mBp + mSpNp + mSpWork + acc.dc + acc.irp + acc.ps + acc.priv + mDiv + mSell + mRm + mIsa,
        balances: {
          dc: s.acc.dcPension.bal,
          irp: s.acc.irp.bal,
          ps: s.acc.pensionSavings.bal,
          priv: s.acc.privatePension.bal,
          stock: s.stock.bal,
          isa: s.isa.bal,
          house: s.house.price,
          rmLoan: s.house.loan,
          houseEquity,
          financialTotal: fin,
          netWorth: fin + houseEquity,
        },
      });
    }

    // 세법상 한도 내/한도 초과(연금외수령) 인출액 분리
    // 1) DC
    const dcTotal = sums.dc;
    const dcWithin = Math.min(dcTotal, limits.dcPension);
    const dcOver = Math.max(0, dcTotal - dcWithin);
    const dcSevRatio = num(assets.dcPension.severancePrincipalRatio) / 100.0;

    // 2) IRP
    const irpTotal = sums.irp;
    const irpWithin = Math.min(irpTotal, limits.irp);
    const irpOver = Math.max(0, irpTotal - irpWithin);
    const irpSevRatio = num(assets.irp.severancePrincipalRatio) / 100.0;

    // 3) 연금저축
    const psTotal = sums.ps;
    const psWithin = Math.min(psTotal, limits.pensionSavings);
    const psOver = Math.max(0, psTotal - psWithin);
    const psNonTaxRatio = num(assets.pensionSavings.nonTaxablePrincipalRatio) / 100.0;

    const taxAndNhis = calculateAnnualTaxesAndNhis(
      {
        age,
        salaryAnnualGross: sums.salaryGross,
        salaryTaxAnnual: sums.salaryTax,
        salaryFourMajorAnnual: sums.salaryFourMajor,
        isEmployed,
        npAnnual: sums.np,
        npTaxableAnnual: sums.np * (num(np.taxableRatio, 100) / 100.0),
        dcAnnual: sums.dc,
        dcSeveranceWithinLimit: dcWithin * dcSevRatio,
        dcSeveranceOverLimit: dcOver * dcSevRatio,
        dcTaxableWithinLimit: dcWithin * (1 - dcSevRatio),
        dcTaxableOverLimit: dcOver * (1 - dcSevRatio),
        dcYearsSinceStart,
        dcEffSevRate: num(assets.dcPension.effectiveSeveranceTaxRate, 5.5),
        irpAnnual: sums.irp,
        irpSeveranceWithinLimit: irpWithin * irpSevRatio,
        irpSeveranceOverLimit: irpOver * irpSevRatio,
        irpTaxableWithinLimit: irpWithin * (1 - irpSevRatio),
        irpTaxableOverLimit: irpOver * (1 - irpSevRatio),
        irpYearsSinceStart,
        irpEffSevRate: num(assets.irp.effectiveSeveranceTaxRate, 5.5),
        psAnnual: sums.ps,
        psTaxableWithinLimit: psWithin * (1 - psNonTaxRatio),
        psTaxableOverLimit: psOver * (1 - psNonTaxRatio),
        privAnnual: sums.priv,
        privTaxableAnnual: assets.privatePension.isTaxFree ? 0 : sums.priv * 0.5,
        stockDividendAnnual: sums.stockDiv,
        stockSellGainForeignAnnual: sums.foreignGain,
        houseMarketPrice: hs.enabled ? s.house.price : 0,
        houseOfficialRatio: num(hs.officialPriceRatio, 69),
      },
      taxConfig
    );

    // ISA 만기 연금계좌 이전 추가 세액공제: 이전금액의 10%(연 최대 300만원), 그 해 납부할 소득세 한도 내(환급 없음)
    const isaCreditApplied = Math.min(
      sums.isaCredit,
      ISA_TRANSFER_CREDIT_CAP,
      Math.max(0, taxAndNhis.monthlyTax * 12.0)
    );
    if (isaCreditApplied > 0) {
      taxAndNhis.monthlyTax -= isaCreditApplied / 12.0;
      taxAndNhis.totalMonthlyCost -= isaCreditApplied / 12.0;
    }
    taxAndNhis.isaCreditApplied = isaCreditApplied;

    // 건강보험 임의계속가입: 해당 개월은 지역보험료 대신 (퇴직 전 평균 보수월액 × 보험료율 × 본인 부담 비율) + 장기요양
    let nhisContInfo = null;
    if (ctx.nhisCont && !isEmployed) {
      const nc = ctx.nhisCont;
      const yStart = yIdx * 12, yEnd = yStart + 12;
      const overlap = Math.max(0, Math.min(nc.endIdx, yEnd) - Math.max(nc.startIdx, yStart));
      if (overlap > 0) {
        const rateNhis = (taxConfig.nhisRate || TR().legacy.nhisRate) / 100.0;
        const rateLtci = (taxConfig.ltciRateOfNhis || TR().legacy.ltciRateOfNhis) / 100.0;
        const contMonthly = Math.max(TR().minPremium(taxConfig), Math.min(TR().capPremium(taxConfig), nc.wage * rateNhis)) * nc.burden * (1 + rateLtci);
        const local = taxAndNhis.monthlyNhis;
        const blended = (overlap * contMonthly + (12 - overlap) * local) / 12.0;
        taxAndNhis.totalMonthlyCost += blended - local;
        taxAndNhis.monthlyNhisIncomePart = (overlap * contMonthly + (12 - overlap) * taxAndNhis.monthlyNhisIncomePart) / 12.0;
        taxAndNhis.monthlyNhisPropertyPart = taxAndNhis.monthlyNhisPropertyPart * (12 - overlap) / 12.0;
        taxAndNhis.monthlyNhis = blended;
        nhisContInfo = { months: overlap, contMonthly, localMonthly: local };
      }
    }

    // 배우자 세금·건강보험(부부 합산 모드)
    let spouseInfo = null;
    if (ctx.spouse) {
      const sp2 = ctx.spouse;
      const rateNhis = (taxConfig.nhisRate || TR().legacy.nhisRate) / 100.0;
      const rateLtci = (taxConfig.ltciRateOfNhis || TR().legacy.ltciRateOfNhis) / 100.0;
      let spTax = 0, spFour = 0, spNhis = 0;
      const npTaxable = sums.spNp * (sp2.npTaxable / 100.0);
      if (npTaxable > 0) {
        const ded = calcPensionIncomeDeduction(npTaxable);
        spTax += calcProgressiveNationalIncomeTax(Math.max(0, npTaxable - ded - 1.5)) * 1.1; // 본인 기본공제 150만원, 지방소득세 10%
      }
      const spEmployed = sums.spWork > 0;
      if (spEmployed) {
        const r = calcEarnedIncomeMonthly(sums.spWork / 12.0, 1.5, taxConfig);
        spTax += r.taxMonthly * 12.0;
        spFour = r.fourMajorTotal * 12.0; // 직장 4대보험(건보·요양·국민연금·고용) 근로자분
      } else if (sp2.nhisMode === "regional") {
        const assessed = sums.spNp * 0.5; // 지역가입자 세대원: 공적연금 50% 반영, 소득 336만원 이하는 최저보험료
        const incPart = assessed <= 3.36 ? TR().minPremium(taxConfig) : (assessed / 12.0) * rateNhis;
        spNhis = incPart * (1 + rateLtci);
      }
      // 배우자가 직장가입자이면 본인이 피부양자(소득 연 2,000만원 이하·재산 과세표준 5.4억 이하)로 올라 건강보험료가 0원이 될 수 있음
      let primaryDependent = false;
      if (spEmployed && !isEmployed) {
        const pensionTaxable = sums.dc * (1 - dcSevRatio) + sums.irp * (1 - irpSevRatio) + sums.ps * (1 - psNonTaxRatio);
        const incomeProxy = sums.np + sums.stockDiv + (assets.privatePension.isTaxFree ? 0 : sums.priv * 0.5) + pensionTaxable;
        const propBase = hs.enabled ? s.house.price * (num(hs.officialPriceRatio, 69) / 100.0) * 0.6 : 0;
        if (incomeProxy <= 20.0 && propBase <= 540.0) {
          primaryDependent = true;
          taxAndNhis.totalMonthlyCost -= taxAndNhis.monthlyNhis;
          taxAndNhis.monthlyNhis = 0;
          taxAndNhis.monthlyNhisIncomePart = 0;
          taxAndNhis.monthlyNhisPropertyPart = 0;
        }
      }
      const spCostMonthly = (spTax + spFour) / 12.0 + spNhis;
      taxAndNhis.monthlyTax += spTax / 12.0;
      taxAndNhis.monthlyNhis += spFour / 12.0 + spNhis;
      taxAndNhis.totalMonthlyCost += spCostMonthly;
      spouseInfo = { npAnnual: sums.spNp, workAnnual: sums.spWork, taxAnnual: spTax, fourMajorAnnual: spFour, nhisAnnual: spNhis * 12.0, primaryDependent };
    }

    const annualGross =
      sums.salaryGross + sums.np + sums.ui + sums.bp + sums.spNp + sums.spWork + sums.dc + sums.irp + sums.ps + sums.priv +
      sums.stockDiv + sums.stockSell + sums.rm + sums.isa;
    const avgGross = annualGross / 12.0;
    const avgNet = avgGross - taxAndNhis.totalMonthlyCost;

    return { age, calendarYear, months, sums, taxAndNhis, avgGross, avgNet, eventRes, fillTotals, manualTotals, limits, dcOver, irpOver, psOver, dcStartBal, irpStartBal, psStartBal, isEmployed, salaryCalcResult, spouseInfo, nhisContInfo, saleCash, npStoppedMonths };
  }
function solveYearForTarget(ctx, s0, yIdx, order, targetNominal, measure) {
    const trial = (G) => {
      const st = cloneSimState(s0);
      const r = simulateYear(ctx, st, yIdx, G > 0 ? { G, order } : null);
      return { r, st, G };
    };
    const val = (t) => (measure === "gross" ? t.r.avgGross : t.r.avgNet);

    const t0 = trial(0);
    if (val(t0) >= targetNominal - 1e-4) return t0;

    let available = 0;
    for (const k of order) {
      available += k === "stockPortfolio" ? s0.stock.bal : s0.acc[k].bal;
    }
    let hi = (available * 1.2) / 12 + 0.05;
    const tHi = trial(hi);
    if (val(tHi) < targetNominal) return tHi; // 자산 소진 -> 목표 미달

    let lo = 0;
    let best = tHi;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const t = trial(mid);
      const v = val(t);
      if (v >= targetNominal) {
        hi = mid;
        best = t;
        if (v - targetNominal < 0.002) break;
      } else {
        lo = mid;
      }
    }
    return best;
  }

  /**
   * 전체 기간 시뮬레이션 실행
   * @param {Object} state 사용자 설정
   * @param {Object} opts { lite: true 이면 월별 레코드 생략(최적화용), shocks: 연도별 수익률 충격 배열(몬테카를로용) }
   */
  function runSimulation(state, opts = {}) {
    const lite = Boolean(opts.lite);
    const meta = state.meta;
    migrateTaxConfig(state.taxConfig);
    const taxConfig = state.taxConfig;
    const assets = state.assets;
    const target = normalizeTarget(state);

    const startAge = Math.max(20, Math.min(95, num(meta.currentAge, 52)));
    const endAge = Math.max(startAge + 1, Math.min(110, num(meta.endAge, 95)));
    const baseYear = num(meta.baseYear, 2026);
    const inflationRate = num(meta.inflationRate) / 100.0;
    const isRealValue = meta.valueMode === "real";

    // 연금개시나이에 목표 생활비 적용 시작 나이 자동 반영
    const targetStartAge = num(target.startAge, 60);
    if (assets.dcPension) assets.dcPension.startAge = targetStartAge;
    if (assets.irp) assets.irp.startAge = targetStartAge;
    if (assets.pensionSavings) assets.pensionSavings.startAge = targetStartAge;
    if (assets.privatePension) assets.privatePension.startAge = targetStartAge;
    if (assets.stockPortfolio) assets.stockPortfolio.startAge = targetStartAge;

    const ctx = {
      assets,
      taxConfig,
      startAge,
      baseYear,
      inflationRate,
      targetEnabled: Boolean(target.enabled),
      shocks: opts.shocks || null,
      events: Array.isArray(state.events) ? state.events : [],
      spouse: normalizeSpouse(state.spouse),
      ui: planUnemployment(state.unemployment, startAge, baseYear),
      nhisCont: normalizeNhisContinue(state.nhisContinue, startAge),
      bp: normalizeBasicPension(state.basicPension),
    };

    const autoOrder = target.enabled
      ? target.priorityOrder.filter(
          (k) => assets[k] && assets[k].enabled && assets[k].cifMode === "auto"
        )
      : [];

    let s = initSimState(assets);
    const yearlyRecords = [];
    const monthlyRecords = [];
    const conv = (val, f) => (isRealValue ? val / f : val);
    const convBal = (b, f) => ({
      dc: conv(b.dc, f),
      irp: conv(b.irp, f),
      ps: conv(b.ps, f),
      priv: conv(b.priv, f),
      stock: conv(b.stock, f),
      isa: conv(b.isa || 0, f),
      house: conv(b.house, f),
      rmLoan: conv(b.rmLoan, f),
      houseEquity: conv(b.houseEquity, f),
      financialTotal: conv(b.financialTotal, f),
      netWorth: conv(b.netWorth, f),
    });

    let shortfallYears = 0;
    let firstShortfallAge = null;
    let totalShortfallAnnual = 0;

    const totalYears = endAge - startAge + 1;
    for (let yIdx = 0; yIdx < totalYears; yIdx++) {
      const age = startAge + yIdx;
      const yf = Math.pow(1 + inflationRate, yIdx);

      const targetActive = target.enabled && age >= num(target.startAge, 60);
      const targetNominal = targetActive
        ? spendingReal(target, age) * (target.basis === "real" ? yf : 1)
        : null;

      let out;
      if (targetActive && autoOrder.length > 0) {
        out = solveYearForTarget(ctx, s, yIdx, autoOrder, targetNominal, target.measure);
        s = out.st;
      } else {
        const r = simulateYear(ctx, s, yIdx, null);
        out = { r, st: s };
      }
      const yr = out.r;
      const tx = yr.taxAndNhis;

      const measured = target.measure === "gross" ? yr.avgGross : yr.avgNet;
      const shortfall = targetActive ? Math.max(0, targetNominal - measured) : 0;
      if (shortfall > 0.005) {
        shortfallYears++;
        if (firstShortfallAge === null) firstShortfallAge = age;
        totalShortfallAnnual += shortfall * 12;
      }

      const mTaxAvg = conv(tx.monthlyTax, yf);
      const mNhisAvg = conv(tx.monthlyNhis, yf);
      const mPropAvg = conv(tx.monthlyPropertyTax, yf);
      const grossAvg = conv(yr.avgGross, yf);
      const costAvg = mTaxAvg + mNhisAvg + mPropAvg;
      const endItem = yr.months[11];
      const fmtKorMan = (mVal) => {
        const man = Math.round(mVal * 100);
        if (man <= 0) return "0원";
        const eok = Math.floor(man / 10000);
        const remMan = man % 10000;
        if (eok > 0 && remMan > 0) return `${eok}억 ${remMan.toLocaleString()}만원`;
        if (eok > 0) return `${eok}억원`;
        return `${remMan.toLocaleString()}만원`;
      };
      const fillDesc = Object.entries(yr.fillTotals)
        .filter(([, v]) => v > 0.01)
        .map(([k, v]) => `${AUTO_LABELS[k]} ${fmtKorMan(conv(v / 12, yf))}`)
        .join(", ");

      if (!lite) {
        for (const item of yr.months) {
          const f = item.inflationFactor;
          const grossCif = conv(item.grossCif, f);
          const mTax = conv(tx.monthlyTax, f);
          const mNhis = conv(tx.monthlyNhis, f);
          const mProp = conv(tx.monthlyPropertyTax, f);
          const totalCost = mTax + mNhis + mProp;
          monthlyRecords.push({
            age: item.age,
            year: item.year,
            month: item.month,
            label: item.label,
            salary: conv(item.salary, f),
            salaryNet: conv(item.salaryNet, f),
            np: conv(item.np, f),
            dc: conv(item.dc, f),
            irp: conv(item.irp, f),
            ps: conv(item.ps, f),
            priv: conv(item.priv, f),
            stock: conv(item.stock, f),
            isa: conv(item.isa || 0, f),
            stockDiv: conv(item.stockDiv, f),
            stockSell: conv(item.stockSell, f),
            housingRm: conv(item.housingRm, f),
            grossCif,
            tax: mTax,
            nhis: mNhis,
            propertyTax: mProp,
            totalCost,
            netCif: Math.max(0, grossCif - totalCost),
            target: targetActive ? conv(targetNominal, f) : null,
            shortfall: conv(shortfall, f),
            fillDesc,
            chosenTaxRule: tx.chosenPrivatePensionTaxRule,
            balances: convBal(item.balances, f),
            taxBreakdown: {
              salaryTax: conv(tx.taxBreakdown.salaryTax || 0, f),
              dcTotal: conv(tx.taxBreakdown.dcTotal, f),
              dcSeverance: conv(tx.taxBreakdown.dcSeverance, f),
              dcPenalty: conv(tx.taxBreakdown.dcPenalty, f),
              irpTotal: conv(tx.taxBreakdown.irpTotal, f),
              irpSeverance: conv(tx.taxBreakdown.irpSeverance, f),
              irpPenalty: conv(tx.taxBreakdown.irpPenalty, f),
              psTotal: conv(tx.taxBreakdown.psTotal, f),
              psPenalty: conv(tx.taxBreakdown.psPenalty, f),
              npTax: conv(tx.taxBreakdown.npTax, f),
              stockDivTax: conv(tx.taxBreakdown.stockDivTax, f),
              stockCapGainTax: conv(tx.taxBreakdown.stockCapGainTax, f),
              stockTotal: conv(tx.taxBreakdown.stockTotal, f),
              privatePensionLowTax: conv(tx.taxBreakdown.privatePensionLowTax, f),
            },
            details: {
              salary: {
                isEmployed: yr.isEmployed,
              },
            },
          });
        }
      }

      // 당해 연도 기말 잔액과 기초 잔액 간 자산변동액 계산 (금융자산별 & 주택/순자산)
      const prevBal = yIdx === 0
        ? {
            dc: conv(num(assets.dcPension.enabled ? assets.dcPension.currentBalance : 0), yf),
            irp: conv(num(assets.irp.enabled ? assets.irp.currentBalance : 0), yf),
            ps: conv(num(assets.pensionSavings.enabled ? assets.pensionSavings.currentBalance : 0), yf),
            priv: conv(num(assets.privatePension.enabled ? assets.privatePension.currentBalance : 0), yf),
            stock: conv(num(assets.stockPortfolio.enabled ? assets.stockPortfolio.currentBalance : 0), yf),
            isa: conv(num(assets.isa && assets.isa.enabled ? assets.isa.currentBalance : 0), yf),
            financialTotal: conv(
              (assets.dcPension.enabled ? num(assets.dcPension.currentBalance) : 0) +
              (assets.irp.enabled ? num(assets.irp.currentBalance) : 0) +
              (assets.pensionSavings.enabled ? num(assets.pensionSavings.currentBalance) : 0) +
              (assets.stockPortfolio.enabled ? num(assets.stockPortfolio.currentBalance) : 0) +
              (assets.isa && assets.isa.enabled ? num(assets.isa.currentBalance) : 0),
              yf
            ),
            houseEquity: conv(
              assets.housing.enabled ? num(assets.housing.currentMarketPrice) : 0,
              yf
            ),
            netWorth: conv(
              (assets.dcPension.enabled ? num(assets.dcPension.currentBalance) : 0) +
              (assets.irp.enabled ? num(assets.irp.currentBalance) : 0) +
              (assets.pensionSavings.enabled ? num(assets.pensionSavings.currentBalance) : 0) +
              (assets.stockPortfolio.enabled ? num(assets.stockPortfolio.currentBalance) : 0) +
              (assets.isa && assets.isa.enabled ? num(assets.isa.currentBalance) : 0) +
              (assets.housing.enabled ? num(assets.housing.currentMarketPrice) : 0),
              yf
            ),
          }
        : yearlyRecords[yIdx - 1].balances;

      const curBal = convBal(endItem.balances, yf);
      const assetDelta = {
        dc: curBal.dc - prevBal.dc,
        irp: curBal.irp - prevBal.irp,
        ps: curBal.ps - prevBal.ps,
        priv: curBal.priv - prevBal.priv,
        stock: curBal.stock - prevBal.stock,
        isa: curBal.isa - (prevBal.isa || 0),
        financialTotal: curBal.financialTotal - prevBal.financialTotal,
        houseEquity: curBal.houseEquity - prevBal.houseEquity,
        netWorth: curBal.netWorth - prevBal.netWorth,
      };

      yearlyRecords.push({
        age,
        year: yr.calendarYear,
        label: `${age}세 (${yr.calendarYear})`,
        salary: conv(yr.sums.salaryGross / 12, yf),
        salaryNet: conv(yr.sums.salaryNet / 12, yf),
        np: conv(yr.sums.np / 12, yf),
        dc: conv(yr.sums.dc / 12, yf),
        irp: conv(yr.sums.irp / 12, yf),
        ps: conv(yr.sums.ps / 12, yf),
        priv: conv(yr.sums.priv / 12, yf),
        stock: conv((yr.sums.stockDiv + yr.sums.stockSell) / 12, yf),
        stockDiv: conv(yr.sums.stockDiv / 12, yf),
        stockSell: conv(yr.sums.stockSell / 12, yf),
        housingRm: conv(yr.sums.rm / 12, yf),
        eventIn: conv(yr.eventRes.inNominal, yf),
        eventOut: conv(yr.eventRes.outNominal, yf),
        eventUnfunded: conv(yr.eventRes.unfunded, yf),
        eventItems: yr.eventRes.items.map((it) => ({ label: it.label, kind: it.kind, amount: conv(it.amount, yf), unfunded: conv(it.unfunded || 0, yf) })),
        isa: conv(yr.sums.isa / 12, yf),
        isaTax: conv(yr.sums.isaTax, yf),
        isaTransfer: conv(yr.sums.isaTransfer, yf),
        isaCredit: conv(tx.isaCreditApplied || 0, yf),
        npStoppedMonths: yr.npStoppedMonths || 0,
        housingSale: conv(yr.saleCash || 0, yf),
        unemployment: conv(yr.sums.ui / 12, yf),
        basicPension: conv(yr.sums.bp / 12, yf),
        nhisContinue: yr.nhisContInfo ? { months: yr.nhisContInfo.months, contMonthly: conv(yr.nhisContInfo.contMonthly, yf), localMonthly: conv(yr.nhisContInfo.localMonthly, yf) } : null,
        spouse: yr.spouseInfo ? { np: conv(yr.spouseInfo.npAnnual / 12, yf), work: conv(yr.spouseInfo.workAnnual / 12, yf), tax: conv(yr.spouseInfo.taxAnnual / 12, yf), fourMajor: conv(yr.spouseInfo.fourMajorAnnual / 12, yf), nhis: conv(yr.spouseInfo.nhisAnnual / 12, yf), primaryDependent: yr.spouseInfo.primaryDependent } : null,
        grossCif: grossAvg,
        tax: mTaxAvg,
        nhis: mNhisAvg,
        propertyTax: mPropAvg,
        totalCost: costAvg,
        netCif: Math.max(0, grossAvg - costAvg),
        target: targetActive ? conv(targetNominal, yf) : null,
        shortfall: conv(shortfall, yf),
        fillDesc,
        chosenTaxRule: tx.chosenPrivatePensionTaxRule,
        privateTaxableAnnual: conv(tx.privatePensionTaxableTotalAnnual || 0, yf),
        taxSavedAnnual: conv(tx.taxSavedByOptimizationAnnual, yf),
        balances: curBal,
        assetDelta,
        taxBreakdown: {
          salaryTax: conv(tx.taxBreakdown.salaryTax || 0, yf),
          dcTotal: conv(tx.taxBreakdown.dcTotal, yf),
          dcSeverance: conv(tx.taxBreakdown.dcSeverance, yf),
          dcPenalty: conv(tx.taxBreakdown.dcPenalty, yf),
          irpTotal: conv(tx.taxBreakdown.irpTotal, yf),
          irpSeverance: conv(tx.taxBreakdown.irpSeverance, yf),
          irpPenalty: conv(tx.taxBreakdown.irpPenalty, yf),
          psTotal: conv(tx.taxBreakdown.psTotal, yf),
          psPenalty: conv(tx.taxBreakdown.psPenalty, yf),
          npTax: conv(tx.taxBreakdown.npTax, yf),
          stockDivTax: conv(tx.taxBreakdown.stockDivTax, yf),
          stockCapGainTax: conv(tx.taxBreakdown.stockCapGainTax, yf),
          stockTotal: conv(tx.taxBreakdown.stockTotal, yf),
          privatePensionLowTax: conv(tx.taxBreakdown.privatePensionLowTax, yf),
        },
        details: {
          salary: {
            totalMonthly: conv(yr.sums.salaryGross / 12, yf),
            grossMonthly: conv(yr.sums.salaryGross / 12, yf),
            netMonthly: conv(yr.sums.salaryNet / 12, yf),
            taxMonthly: conv(yr.sums.salaryTax / 12, yf),
            fourMajorMonthly: conv(yr.sums.salaryFourMajor / 12, yf),
            isEmployed: yr.isEmployed,
            startAge: assets.earnedIncome ? num(assets.earnedIncome.startAge) : 0,
            workYears: assets.earnedIncome ? num(assets.earnedIncome.workYears) : 0,
            rawCalc: yr.salaryCalcResult,
          },
          dc: {
            totalMonthly: conv(yr.sums.dc / 12, yf),
            fillMonthly: conv(yr.fillTotals.dcPension / 12, yf),
            manualMonthly: conv(yr.manualTotals.dcPension / 12, yf),
            startBal: conv(yr.dcStartBal, yf),
            annualLimit: yr.limits.dcPension === Infinity ? Infinity : conv(yr.limits.dcPension, yf),
            isAuto: target.enabled && assets.dcPension.cifMode === "auto",
            mode: assets.dcPension.withdrawalMode,
            growthRatio: num(assets.dcPension.growthRatio, 60),
            growthReturnRate: num(assets.dcPension.growthReturnRate, 5.0),
            dividendRatio: num(assets.dcPension.dividendRatio, 40),
            dividendReturnRate: num(assets.dcPension.dividendReturnRate, 3.5),
            divMonthly: conv((yr.dcStartBal * (num(assets.dcPension.dividendRate) / 100.0)) / 12, yf),
            sellMonthly: conv(Math.max(0, (yr.sums.dc / 12) - (yr.dcStartBal * (num(assets.dcPension.dividendRate) / 100.0)) / 12), yf),
          },
          irp: {
            totalMonthly: conv(yr.sums.irp / 12, yf),
            fillMonthly: conv(yr.fillTotals.irp / 12, yf),
            manualMonthly: conv(yr.manualTotals.irp / 12, yf),
            startBal: conv(yr.irpStartBal, yf),
            annualLimit: yr.limits.irp === Infinity ? Infinity : conv(yr.limits.irp, yf),
            isAuto: target.enabled && assets.irp.cifMode === "auto",
            mode: assets.irp.withdrawalMode,
            capAnnualLimit: Boolean(assets.irp.capAnnualLimit),
            maxAnnualPayout: 15.0,
            sharedAnnualLimit: 15.0,
            sharedMonthlyTotal: conv((yr.sums.irp + yr.sums.ps) / 12, yf),
            sharedAnnualTotal: conv(yr.sums.irp + yr.sums.ps, yf),
            divMonthly: conv((yr.irpStartBal * (num(assets.irp.dividendRate) / 100.0)) / 12, yf),
            sellMonthly: conv(Math.max(0, (yr.sums.irp / 12) - (yr.irpStartBal * (num(assets.irp.dividendRate) / 100.0)) / 12), yf),
          },
          ps: {
            totalMonthly: conv(yr.sums.ps / 12, yf),
            fillMonthly: conv(yr.fillTotals.pensionSavings / 12, yf),
            manualMonthly: conv(yr.manualTotals.pensionSavings / 12, yf),
            startBal: conv(yr.psStartBal, yf),
            annualLimit: yr.limits.pensionSavings === Infinity ? Infinity : conv(yr.limits.pensionSavings, yf),
            isAuto: target.enabled && assets.pensionSavings.cifMode === "auto",
            mode: assets.pensionSavings.withdrawalMode,
            capAnnualLimit: Boolean(assets.pensionSavings.capAnnualLimit),
            maxAnnualPayout: 15.0,
            sharedAnnualLimit: 15.0,
            sharedMonthlyTotal: conv((yr.sums.irp + yr.sums.ps) / 12, yf),
            sharedAnnualTotal: conv(yr.sums.irp + yr.sums.ps, yf),
            growthRatio: num(assets.pensionSavings.growthRatio, 60),
            growthReturnRate: num(assets.pensionSavings.growthReturnRate, 5.0),
            dividendRatio: num(assets.pensionSavings.dividendRatio, 40),
            dividendReturnRate: num(assets.pensionSavings.dividendReturnRate, 3.5),
            divMonthly: conv((yr.psStartBal * (num(assets.pensionSavings.dividendRate) / 100.0)) / 12, yf),
            sellMonthly: conv(Math.max(0, (yr.sums.ps / 12) - (yr.psStartBal * (num(assets.pensionSavings.dividendRate) / 100.0)) / 12), yf),
          },
          priv: {
            totalMonthly: conv(yr.sums.priv / 12, yf),
            fillMonthly: conv(yr.fillTotals.privatePension / 12, yf),
            manualMonthly: conv(yr.manualTotals.privatePension / 12, yf),
            startAge: num(assets.privatePension.startAge),
            payoutYears: num(assets.privatePension.payoutYears, 10),
            monthlyPayout: num(assets.privatePension.monthlyPayout || assets.privatePension.fixedMonthly || 1.0),
            isTaxFree: Boolean(assets.privatePension.isTaxFree),
          },
          stock: {
            totalMonthly: conv((yr.sums.stockDiv + yr.sums.stockSell) / 12, yf),
            divMonthly: conv(yr.sums.stockDiv / 12, yf),
            sellMonthly: conv(yr.sums.stockSell / 12, yf),
            fillMonthly: conv(yr.fillTotals.stockPortfolio / 12, yf),
            isAuto: target.enabled && assets.stockPortfolio.cifMode === "auto",
            sellMode: assets.stockPortfolio.principalWithdrawalMode,
          },
          np: {
            totalMonthly: conv(yr.sums.np / 12, yf),
            startAge: num(assets.nationalPension.startAge),
            baseAmount: num(assets.nationalPension.monthlyAmountAtStart),
          },
          housingRm: {
            totalMonthly: conv(yr.sums.rm / 12, yf),
            startAge: num(assets.housing.rmStartAge),
            useRm: assets.housing.useReverseMortgage,
          },
        },
      });
    }

    const activeYears = yearlyRecords.filter((r) => r.grossCif > 0.01);
    const avg = (fn) =>
      activeYears.length ? activeYears.reduce((acc, r) => acc + fn(r), 0) / activeYears.length : 0;
    const avgGrossCif = avg((r) => r.grossCif);
    const avgNetCif = avg((r) => r.netCif);
    const avgMonthlyCost = avg((r) => r.totalCost);

    let peak = yearlyRecords[0];
    for (const r of yearlyRecords) if (r.netCif > peak.netCif) peak = r;
    const age65 = yearlyRecords.find((r) => r.age === 65) || yearlyRecords[Math.min(yearlyRecords.length - 1, 10)];
    const age75 = yearlyRecords.find((r) => r.age === 75) || yearlyRecords[Math.min(yearlyRecords.length - 1, 20)];
    const fin = yearlyRecords[yearlyRecords.length - 1];

    return {
      yearlyRecords,
      monthlyRecords,
      summary: {
        avgGrossCif,
        avgNetCif,
        avgMonthlyCost,
        effectiveDeductionRate: avgGrossCif > 0 ? (avgMonthlyCost / avgGrossCif) * 100 : 0,
        peakAge: peak.age,
        peakNetCif: peak.netCif,
        peakGrossCif: peak.grossCif,
        age65NetCif: age65 ? age65.netCif : 0,
        age65GrossCif: age65 ? age65.grossCif : 0,
        age75NetCif: age75 ? age75.netCif : 0,
        finalFinancialBalance: fin.balances.financialTotal,
        finalHouseEquity: fin.balances.houseEquity,
        finalNetWorth: fin.balances.netWorth,
        finalFinancialBalanceReal: fin.balances.financialTotal / (isRealValue ? 1 : Math.pow(1 + inflationRate, totalYears - 1)),
        finalNetWorthReal: fin.balances.netWorth / (isRealValue ? 1 : Math.pow(1 + inflationRate, totalYears - 1)),
        targetEnabled: Boolean(target.enabled),
        autoAssetCount: autoOrder.length,
        shortfallYears,
        firstShortfallAge,
        totalShortfallAnnual,
        eventUnfundedTotal: yearlyRecords.reduce((a, r) => a + r.eventUnfunded, 0),
        firstEventUnfundedAge: (yearlyRecords.find((r) => r.eventUnfunded > 0.005) || {}).age || null,
      },
    };
  }

  // =========================================================================
  // 최적 조합 추천 (목표 생활비 충족 + 종료시점 잔여재산 최대화)
  // 탐색 변수: 자동조절 자산 인출 우선순위(순열), 국민연금 개시나이, 주택연금 가입 여부/개시나이
  // =========================================================================

  /** 기준 연도를 바꿔 요율 5종을 한 번에 채웁니다. year가 "custom"이면 값은 그대로 둡니다. */
  function applyRateYear(taxConfig, year) {
    if (year === "custom") { taxConfig.rateYear = "custom"; return taxConfig; }
    const r = TR().get(Number(year));
    if (!r) return taxConfig;
    Object.assign(taxConfig, r);
    taxConfig.rateYear = Number(year);
    return taxConfig;
  }

  function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = [];
    arr.forEach((x, i) => {
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      for (const p of permutations(rest)) out.push([x].concat(p));
    });
    return out;
  }

  /** 인출 타임라인: 연도별로 자산을 꺼내는 계좌 조합이 같은 구간끼리 묶어 "55~60세 주식 매각 → 61~79세 IRP+연금저축"처럼 보여줍니다. */
  function buildWithdrawalTimeline(records) {
    const segs = [];
    for (const r of records || []) {
      const src = [];
      if (r.stockSell > 0.01) src.push("주식 매각");
      if (r.ps > 0.01) src.push("연금저축");
      if (r.irp > 0.01) src.push("IRP");
      if (r.dc > 0.01) src.push("퇴직DC");
      if (r.priv > 0.01) src.push("개인연금");
      const key = src.join("+");
      const last = segs[segs.length - 1];
      if (last && last.key === key) last.to = r.age;
      else segs.push({ from: r.age, to: r.age, key, sources: src });
    }
    return segs.filter((g) => g.sources.length > 0);
  }

  /** 두 조합의 차이를 항목별로 설명합니다(양수 = best가 더 유리/많음). 금액은 백만원(명목). */
  function explainCombo(best, base) {
    if (!best || !base) return [];
    return [
      { key: "wealth", label: "종료 시점 잔여재산", delta: best.wealth - base.wealth },
      { key: "tax", label: "평생 세금(소득세·퇴직소득세 등)", delta: base.totalTax - best.totalTax },
      { key: "nhis", label: "평생 건강보험료·장기요양", delta: base.totalNhis - best.totalNhis },
      { key: "shortfall", label: "목표 미달 연수", delta: base.shortfallYears - best.shortfallYears },
    ];
  }

  async function optimizeCombination(state, options = {}) {
    const onProgress = options.onProgress || (() => {});
    const keepManual = Boolean(options.keepManual);
    const base = JSON.parse(JSON.stringify(state));
    base.target = normalizeTarget(base);
    base.target.enabled = true;
    base.meta.valueMode = "nominal";

    let keys = AUTO_CAPABLE.filter((k) => base.assets[k].enabled);
    if (keepManual) {
      const autoKeys = keys.filter((k) => base.assets[k].cifMode === "auto");
      if (autoKeys.length > 0) keys = autoKeys;
    }
    if (keys.length === 0) {
      throw new Error("자동조절에 사용할 금융자산(DC/IRP/연금저축/개인연금/주식)이 활성화되어 있지 않습니다.");
    }
    for (const k of keys) base.assets[k].cifMode = "auto";

    const perms = permutations(keys);
    const npOpts = base.assets.nationalPension.enabled
      ? [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70]
      : [null];
    const rmOpts = base.assets.housing.enabled
      ? [-1, 55, 60, 65, 70, 75, 80, 85]
      : [null];

    const objective = base.target.objective === "financial" ? "financial" : "netWorth";
    const cache = new Map();
    let evalCount = 0;

    const evaluate = (order, npAge, rm) => {
      const key = `${order.join(">")}|${npAge}|${rm}`;
      if (cache.has(key)) return cache.get(key);
      const st = JSON.parse(JSON.stringify(base));
      st.target.priorityOrder = normalizeOrder(order);
      if (npAge !== null) st.assets.nationalPension.startAge = npAge;
      if (rm !== null) {
        if (rm < 0) st.assets.housing.useReverseMortgage = false;
        else {
          st.assets.housing.useReverseMortgage = true;
          st.assets.housing.rmStartAge = rm;
        }
      }
      const simRes = runSimulation(st, { lite: true });
      const sm = simRes.summary;
      let totalTax = 0, totalNhis = 0;
      for (const r of simRes.yearlyRecords) { totalTax += r.tax * 12; totalNhis += r.nhis * 12; }
      const wealth = objective === "financial" ? sm.finalFinancialBalance : sm.finalNetWorth;
      const item = {
        order: order.slice(),
        orderLabel: order.map((k) => AUTO_LABELS[k]).join(" → "),
        npAge,
        rm,
        wealth,
        finalFinancial: sm.finalFinancialBalance,
        finalNetWorth: sm.finalNetWorth,
        shortfallYears: sm.shortfallYears,
        firstShortfallAge: sm.firstShortfallAge,
        totalShortfall: sm.totalShortfallAnnual,
        totalTax,
        totalNhis,
        timeline: buildWithdrawalTimeline(simRes.yearlyRecords),
        // 목표 미달은 강한 페널티 (부족액 1백만원당 잔여재산 100백만원 차감)
        score: wealth - 100 * sm.totalShortfallAnnual,
      };
      cache.set(key, item);
      evalCount++;
      return item;
    };

    const yieldUI = () => new Promise((r) => setTimeout(r, 0));

    const curOrder = base.target.priorityOrder.filter((k) => keys.includes(k));
    const curNp = npOpts[0] === null ? null : num(base.assets.nationalPension.startAge, 65);
    const curRm = rmOpts[0] === null
      ? null
      : base.assets.housing.useReverseMortgage ? num(base.assets.housing.rmStartAge, 70) : -1;

    const baseline = evaluate(curOrder, curNp, curRm);
    let best = baseline;
    const totalPlanned = perms.length + npOpts.length * rmOpts.length;

    for (let round = 0; round < 3; round++) {
      let improved = false;
      let i = 0;
      for (const p of perms) {
        const it = evaluate(p, best.npAge, best.rm);
        if (it.score > best.score + 1e-6) { best = it; improved = true; }
        if (++i % 12 === 0) {
          onProgress(round, Math.min(99, Math.round((i / totalPlanned) * 100)), evalCount);
          await yieldUI();
        }
      }
      for (const npAge of npOpts) {
        for (const rm of rmOpts) {
          const it = evaluate(best.order, npAge, rm);
          if (it.score > best.score + 1e-6) { best = it; improved = true; }
          if (++i % 12 === 0) {
            onProgress(round, Math.min(99, Math.round((i / totalPlanned) * 100)), evalCount);
            await yieldUI();
          }
        }
      }
      if (!improved) break;
    }

    const top = [...cache.values()].sort((a, b) => b.score - a.score).slice(0, 8);
    return { best, baseline, top, evaluated: evalCount, keys, objective };
  }

  global.SimulatorEngine = {
    createDefaultState,
    getSamplePresets,
    migrateTaxConfig,
    applyRateYear,
    spendingReal,
    estimateReverseMortgageMonthly,
    runSimulation,
    optimizeCombination,
    normalizeOrder,
    AUTO_CAPABLE,
    AUTO_LABELS,
    // 단위 테스트용 내부 계산 함수 (UI에서는 사용하지 않음)
    _internal: {
      calcPensionIncomeDeduction,
      calcProgressiveNationalIncomeTax,
      calcEarnedIncomeDeduction,
      calcNhisPropertyMonthly,
      calcMonthlyHousingPropertyTax,
      calcEarnedIncomeMonthly,
      normalizeSpouse,
      normalizeNhisContinue,
      normalizeBasicPension,
      buildWithdrawalTimeline,
      explainCombo,
      planUnemployment,
      unemploymentDays,
      earnedGrossAt,
      earnedSegments,
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
