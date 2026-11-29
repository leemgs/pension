// 시작 마법사(docs/wizard.js) 검증: 답변 → 시뮬레이터 상태 변환, 검증, 시뮬레이션 실행 가능성
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console, setTimeout };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "analysis", "wizard"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
const E = sb.SimulatorEngine, A = sb.SimulatorAnalysis, W = sb.SimulatorWizard;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ""} 기대 ${b}, 실제 ${a}`);
const clone = (o) => JSON.parse(JSON.stringify(o));

test("기본 답변: 만원 → 백만원 변환과 은퇴 나이 연동", () => {
  const st = W.buildStateFromAnswers(E, {});
  const a = st.assets;
  assert.strictEqual(st.meta.currentAge, 50); assert.strictEqual(st.meta.endAge, 95);
  assert.strictEqual(st.target.startAge, 60);
  near(st.target.netMonthly, 4);                       // 400만원
  assert.strictEqual(a.earnedIncome.enabled, true);
  near(a.earnedIncome.monthlyGrossSalary, 5); assert.strictEqual(a.earnedIncome.workYears, 10); assert.strictEqual(a.earnedIncome.startAge, 50);
  near(a.nationalPension.monthlyAmountAtStart, 1.5); assert.strictEqual(a.nationalPension.startAge, 65);
  near(a.dcPension.currentBalance, 180); near(a.pensionSavings.currentBalance, 85); near(a.stockPortfolio.currentBalance, 250);
  assert.strictEqual(a.irp.enabled, false); assert.strictEqual(a.privatePension.enabled, false); assert.strictEqual(a.isa.enabled, false);
  assert.strictEqual(a.housing.enabled, true); near(a.housing.currentMarketPrice, 850); assert.strictEqual(a.housing.useReverseMortgage, false);
  assert.strictEqual(st.target.enabled, false);
});

test("0을 입력한 항목은 꺼지고, 은퇴한 경우 근로소득이 없다", () => {
  const st = W.buildStateFromAnswers(E, { currentAge: 62, retireAge: 62, monthlySalary: 400, npMonthly: 0, retirement: 0, pensionSavings: 0, investments: 0, isa: 3000, housePrice: 0 });
  const a = st.assets;
  assert.strictEqual(a.earnedIncome.enabled, false, "이미 은퇴 → 근로소득 없음");
  assert.strictEqual(a.nationalPension.enabled, false); assert.strictEqual(a.dcPension.enabled, false);
  assert.strictEqual(a.pensionSavings.enabled, false); assert.strictEqual(a.stockPortfolio.enabled, false);
  assert.strictEqual(a.housing.enabled, false);
  assert.strictEqual(a.isa.enabled, true); near(a.isa.currentBalance, 30);
});

test("투자 성향이 수익률 가정에 반영된다", () => {
  const c = W.buildStateFromAnswers(E, { style: "conservative" }).assets, g = W.buildStateFromAnswers(E, { style: "aggressive" }).assets;
  assert.ok(c.dcPension.growthReturnRate < g.dcPension.growthReturnRate);
  assert.ok(c.stockPortfolio.priceReturnRate < g.stockPortfolio.priceReturnRate);
  near(W.buildStateFromAnswers(E, { style: "balanced" }).assets.dcPension.growthReturnRate, 5);
});

test("주택연금 선택은 70세(은퇴가 더 늦으면 그 나이)부터", () => {
  const a = W.buildStateFromAnswers(E, { useReverseMortgage: true }).assets.housing;
  assert.strictEqual(a.useReverseMortgage, true); assert.strictEqual(a.rmStartAge, 70);
  assert.strictEqual(W.buildStateFromAnswers(E, { useReverseMortgage: true, retireAge: 75, currentAge: 60 }).assets.housing.rmStartAge, 75);
});

test("검증: 기본값은 통과, 나이 순서·단위 실수·음수를 잡는다", () => {
  assert.strictEqual(Object.keys(W.validateAnswers(W.DEFAULTS)).length, 0);
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, retireAge: 45 }).retireAge, "은퇴 < 현재");
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, endAge: 60 }).endAge, "종료 ≤ 은퇴");
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, currentAge: 10 }).currentAge);
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, monthlySalary: 5000000 }).monthlySalary, "원 단위로 입력한 경우");
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, retirement: -1 }).retirement);
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, retirement: "abc" }).retirement);
  assert.ok(W.validateAnswers({ ...W.DEFAULTS, style: "x" }).style);
  assert.strictEqual(Object.keys(W.validateAnswers({ ...W.DEFAULTS, currentAge: 62, retireAge: 62 })).length, 0, "이미 은퇴한 경우는 허용");
});

test("여러 답변 조합에서 시뮬레이션이 유한한 결과를 내고 원본이 변하지 않는다", () => {
  const combos = [
    {}, { style: "aggressive", isa: 2000 }, { currentAge: 62, retireAge: 62, monthlySalary: 0, useReverseMortgage: true },
    { currentAge: 35, retireAge: 65, endAge: 100, monthlySalary: 700, npMonthly: 200, housePrice: 0 },
    { retirement: 0, pensionSavings: 0, investments: 0, isa: 0, housePrice: 0, npMonthly: 100 },
  ];
  for (const c of combos) {
    const st = W.buildStateFromAnswers(E, c);
    const before = JSON.stringify(st);
    const r = E.runSimulation(clone(st));
    assert.strictEqual(JSON.stringify(st), before);
    assert.ok(r.yearlyRecords.length > 0);
    assert.ok(r.yearlyRecords.every((y) => Number.isFinite(y.grossCif) && Number.isFinite(y.netCif)), JSON.stringify(c));
    assert.ok(Number.isFinite(r.summary.finalNetWorth));
    A.analyzeInputs(st); A.analyzeWarnings(r, st); // 예외 없이 동작
  }
});

test("기본 답변의 입력 점검에는 경고(warn)가 없다", () => {
  const st = W.buildStateFromAnswers(E, {});
  assert.ok(!A.analyzeInputs(st).some((x) => x.level === "warn"));
});
