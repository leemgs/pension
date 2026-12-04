const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console, setTimeout };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "basic", "cases", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, A = sb.SimulatorAnalysis;

test("충격 배열: 지정 구간에만 값이 들어간다", () => {
  const a = JSON.parse(JSON.stringify(A.crashShocks(10, 2, 3, -0.2)));
  assert.deepStrictEqual(a, [0, 0, -0.2, -0.2, -0.2, 0, 0, 0, 0, 0]);
  assert.strictEqual(A.crashShocks(4, 3, 5, -0.1).length, 4);
});

test("지킬 수 있는 월 생활비: 자산이 많을수록 크고 충격 아래에서는 줄어든다", () => {
  const st = sb.SimulatorCases.get("retire55-base").build(E);
  const base = A.maxSustainable(E, st);
  assert.ok(base > 0.5 && base < 20);
  const poor = JSON.parse(JSON.stringify(st)); poor.assets.stockPortfolio.currentBalance = 100; poor.assets.irp.currentBalance = 100;
  assert.ok(A.maxSustainable(E, poor) < base);
  const shocked = A.maxSustainable(E, st, A.crashShocks(st.meta.endAge - st.meta.currentAge + 1, 0, 3, -0.2));
  assert.ok(shocked < base);
});

test("위험 시나리오: 7개 행, 기준 대비 변화 부호, 순서 위험(직후 > 나중)", async () => {
  const st = sb.SimulatorCases.get("retire55-base").build(E);
  const r = await A.runRiskScenarios(E, st);
  assert.strictEqual(r.rows.map((x) => x.key).join(), "base,early,late,infl,long,med,combo");
  const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
  assert.strictEqual(by.base.safeDelta, 0);
  for (const k of ["early", "late", "infl", "long", "med", "combo"]) assert.ok(by[k].safeDelta <= 1e-9, k + " 은 기준보다 나빠야 함");
  assert.ok(by.early.safeMonthly < by.late.safeMonthly, "같은 충격이면 퇴직 직후가 더 불리(순서 위험)");
  assert.ok(by.combo.safeMonthly <= Math.min(by.early.safeMonthly, by.infl.safeMonthly, by.long.safeMonthly) + 1e-9);
  assert.strictEqual(by.long.endAge, st.meta.endAge + 5);
});

test("입력 상태를 바꾸지 않고 같은 입력은 같은 결과를 낸다", async () => {
  const st = sb.SimulatorCases.get("retire55-base").build(E);
  const before = JSON.stringify(st);
  const a = await A.runRiskScenarios(E, st), b = await A.runRiskScenarios(E, st);
  assert.strictEqual(JSON.stringify(st), before);
  assert.strictEqual(JSON.stringify(a.rows.map((x) => x.safeMonthly)), JSON.stringify(b.rows.map((x) => x.safeMonthly)));
});

test("화면 연결: 패널·버튼·실행 함수", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "docs", "simulation.html"), "utf8");
  assert.ok(html.includes('id="riskPanel"') && html.includes('id="riskRun"') && html.includes('id="riskBody"'));
  const app = fs.readFileSync(path.join(__dirname, "..", "docs", "app.js"), "utf8");
  assert.ok(app.includes("runRiskUi") && app.includes("markRiskStale"));
});
