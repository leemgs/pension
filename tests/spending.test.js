// 생활비 곡선(지출 모델) 검증: 연령별 목표 금액, 기본 꺼짐 시 불변, 부족 계산·목표 역산과의 일관성
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console, setTimeout };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
const E = sb.SimulatorEngine, A = sb.SimulatorAnalysis;
const clone = (o) => JSON.parse(JSON.stringify(o));
const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${msg || ""} 기대 ${b}, 실제 ${a}`);

test("기본 상태는 생활비 곡선이 꺼져 있고 목표는 상수다", () => {
  const st = E.createDefaultState();
  assert.strictEqual(st.target.spending.enabled, false);
  near(E.spendingReal(st.target, 60), st.target.netMonthly); near(E.spendingReal(st.target, 95), st.target.netMonthly);
});

test("곡선 계산: 활동기 100% → 중간기 비율 → 후기 비율, 의료·돌봄비는 시작 나이부터 추가 상승", () => {
  const t = { netMonthly: 4, spending: { enabled: true, activeUntilAge: 74, midUntilAge: 84, midRatio: 85, lateRatio: 80, healthStartAge: 75, healthMonthly: 0.5, healthExtraGrowth: 1.5 } };
  near(E.spendingReal(t, 60), 4); near(E.spendingReal(t, 74), 4);
  near(E.spendingReal(t, 75), 4 * 0.85 + 0.5);
  near(E.spendingReal(t, 84), 4 * 0.85 + 0.5 * Math.pow(1.015, 9));
  near(E.spendingReal(t, 85), 4 * 0.8 + 0.5 * Math.pow(1.015, 10));
  // 의료비 0이면 비율만 적용
  t.spending.healthMonthly = 0; near(E.spendingReal(t, 90), 3.2);
  // 부분 설정은 기본값으로 보완
  near(E.spendingReal({ netMonthly: 4, spending: { enabled: true } }, 80), 4 * 0.85 + 0.5 * Math.pow(1.015, 5));
});

test("시뮬레이션의 연도별 목표가 곡선을 따른다 (물가 0%, 현재가치 기준)", () => {
  const st = E.createDefaultState();
  st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  st.target.enabled = true; st.target.netMonthly = 4; st.target.startAge = 60; st.target.basis = "real"; st.target.measure = "net";
  st.target.spending = { ...st.target.spending, enabled: true };
  const r = E.runSimulation(clone(st));
  const at = (age) => r.yearlyRecords.find((x) => x.age === age).target;
  near(at(60), 4, "60세", 1e-6); near(at(75), 3.9, "75세", 1e-6); near(at(85), 3.2 + 0.5 * Math.pow(1.015, 10), "85세", 1e-6);
  assert.ok(r.yearlyRecords.filter((x) => x.age >= 60).every((x) => x.target !== null));
  assert.ok(r.yearlyRecords.filter((x) => x.age < 60).every((x) => x.target === null), "시작 나이 전에는 목표 없음");
});

test("물가가 있으면 목표 전체가 물가만큼 증액된다 (의료비는 추가 상승)", () => {
  const st = E.createDefaultState();
  st.meta.inflationRate = 2; st.meta.valueMode = "nominal";
  st.target.enabled = true; st.target.netMonthly = 4; st.target.startAge = 60; st.target.basis = "real";
  st.target.spending = { ...st.target.spending, enabled: true };
  const r = E.runSimulation(clone(st));
  const rec = r.yearlyRecords.find((x) => x.age === 80);
  const yIdx = 80 - st.meta.currentAge;
  near(rec.target, (4 * 0.85 + 0.5 * Math.pow(1.015, 5)) * Math.pow(1.02, yIdx), "80세 명목", 1e-6);
});

test("곡선을 켜면 고령기 부담이 늘어 부족 연수가 같거나 늘고, 금융자산이 더 빨리 줄어든다", () => {
  const mk = (on) => {
    const st = E.createDefaultState();
    st.meta.inflationRate = 2;
    st.target.enabled = true; st.target.netMonthly = 4.5; st.target.startAge = 60;
    st.target.spending = { ...st.target.spending, enabled: on, midRatio: 100, lateRatio: 100, healthMonthly: 1.5 }; // 비율 변화 없이 의료·돌봄비만 추가
    ["stockPortfolio", "pensionSavings", "irp", "dcPension", "privatePension"].forEach((k) => { st.assets[k].cifMode = "auto"; });
    return E.runSimulation(clone(st));
  };
  const off = mk(false), on = mk(true);
  assert.ok(on.summary.shortfallYears >= off.summary.shortfallYears);
  assert.ok(on.summary.finalFinancialBalance <= off.summary.finalFinancialBalance + 1e-6, "의료비 추가로 종료 자산은 줄어든다");
});

test("목표 역산은 곡선의 기본 생활비 기준으로 일관되게 동작한다", async () => {
  const st = E.createDefaultState();
  st.target.spending = { ...st.target.spending, enabled: true };
  const r = await A.solveReverse(E, st, 4);
  assert.strictEqual(r.ok, true);
  const feasibleAt = (v) => {
    const c = clone(st); c.meta.valueMode = "nominal"; c.target.enabled = true; c.target.netMonthly = v;
    ["dcPension", "irp", "pensionSavings", "stockPortfolio", "privatePension"].forEach((x) => { c.assets[x].cifMode = "auto"; });
    return E.runSimulation(c, { lite: true }).summary.shortfallYears === 0;
  };
  assert.ok(feasibleAt(r.maxSustainable * 0.98), "최대값의 98%는 가능");
  assert.ok(!feasibleAt(r.maxSustainable * 1.04 + 0.02), "최대값을 넘으면 불가능");
  const off = clone(st); off.target.spending.enabled = false;
  const offMax = (await A.solveReverse(E, off, 4)).maxSustainable;
  // 의료·돌봄비만 추가(비율 100%)하면 지속 가능한 기본 생활비는 줄어든다
  const healthOnly = clone(st); healthOnly.target.spending = { ...healthOnly.target.spending, midRatio: 100, lateRatio: 100 };
  assert.ok((await A.solveReverse(E, healthOnly, 4)).maxSustainable < offMax, "의료비만 추가 → 감소");
  // 기본 곡선(고령기 생활비 85%·80%)은 의료비 0.5를 더해도 후기 지출이 줄어 지속 가능한 기본 생활비가 늘어난다
  assert.ok(r.maxSustainable > offMax, "기본 곡선은 후기 지출 감소가 의료비 추가보다 큼");
});

test("입력 점검: 곡선을 켰는데 목표 CIF가 꺼져 있으면 경고", () => {
  const st = E.createDefaultState();
  assert.ok(!A.analyzeInputs(st).some((x) => x.text.includes("생활비 곡선")));
  st.target.spending.enabled = true; st.target.enabled = false;
  assert.ok(A.analyzeInputs(st).some((x) => x.level === "warn" && x.text.includes("생활비 곡선을 켰지만")));
  st.target.enabled = true;
  assert.ok(!A.analyzeInputs(st).some((x) => x.text.includes("생활비 곡선을 켰지만")));
  st.target.spending.healthMonthly = 5;
  assert.ok(A.analyzeInputs(st).some((x) => x.text.includes("의료·돌봄비가 월")));
});
