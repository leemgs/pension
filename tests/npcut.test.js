const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);
function mk(np, salary) {
  const st = E.createDefaultState();
  st.meta.currentAge = 58; st.meta.endAge = 70; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 300, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  Object.assign(st.assets.nationalPension, { enabled: true, startAge: 60, baseAge: 65, applyDeferralRule: true, monthlyAmountAtStart: 1.5, linkToInflation: false, customGrowthRate: 0, ...np });
  if (salary) Object.assign(st.assets.earnedIncome, { enabled: true, startAge: 58, workYears: 5, monthlyGrossSalary: salary });
  st.target.enabled = false;
  return E.runSimulation(st);
}
const at = (sim, a) => sim.yearlyRecords.find((r) => r.age === a);

test("옵션이 꺼져 있으면 근로소득이 많아도 연금이 그대로", () => {
  const sim = mk({}, 5);
  assert.ok(at(sim, 61).np > 0);
  assert.strictEqual(at(sim, 61).npStoppedMonths, 0);
});

test("조기 수령 중 소득이 기준을 넘는 해는 연금 0, 이하이면 지급", () => {
  const over = mk({ earlyIncomeStop: true, earlyIncomeLimit: 3.193511 }, 5);   // 월 500만원 > 기준 → 정지
  assert.strictEqual(at(over, 61).np, 0); assert.strictEqual(at(over, 61).npStoppedMonths, 12);
  const under = mk({ earlyIncomeStop: true, earlyIncomeLimit: 3.193511 }, 2.5); // 월 250만원 ≤ 기준 → 지급
  assert.ok(at(under, 61).np > 0); assert.strictEqual(at(under, 61).npStoppedMonths, 0);
});

test("근로가 끝난 뒤(63세~)에는 다시 지급하고, 65세 이후에는 정지 규칙이 없다", () => {
  const sim = mk({ earlyIncomeStop: true }, 5);   // 58~62세 근로
  assert.strictEqual(at(sim, 62).np, 0);
  assert.ok(at(sim, 63).np > 0);
  const late = mk({ earlyIncomeStop: true, startAge: 65, baseAge: 65 }, 5); // 조기 수령이 아님 → 규칙 없음
  assert.ok(at(late, 65).np > 0 && at(late, 65).npStoppedMonths === 0);
});

test("기준 금액을 바꾸면 따라간다", () => {
  const sim = mk({ earlyIncomeStop: true, earlyIncomeLimit: 6 }, 5);
  assert.ok(at(sim, 61).np > 0);
});

test("조기 감액률(−6%/년)은 기존대로", () => {
  const sim = mk({}, 0);
  close(at(sim, 61).np, 1.5 * (1 - 0.06 * 5)); // 5년 앞당김 → −30%
});
