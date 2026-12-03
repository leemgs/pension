const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share", "nhis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, I = E._internal;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);
const RATE = sb.SimulatorTaxRates.get(2026);

function mk(nc, extra = {}) {
  const st = E.createDefaultState();
  st.meta.currentAge = 55; st.meta.endAge = 65; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 500, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  Object.assign(st.assets.housing, { enabled: true, currentMarketPrice: 850, officialPriceRatio: 69, useReverseMortgage: false });
  st.target.enabled = false;
  if (nc) st.nhisContinue = { ...E.createDefaultState().nhisContinue, enabled: true, ...nc };
  if (extra.work) Object.assign(st.assets.earnedIncome, { enabled: true, startAge: 55, workYears: 20, monthlyGrossSalary: 3 });
  return E.runSimulation(st);
}
const at = (sim, a) => sim.yearlyRecords.find((r) => r.age === a);

test("정규화: 꺼짐·범위·부담 비율", () => {
  assert.strictEqual(I.normalizeNhisContinue(null, 55), null);
  assert.strictEqual(I.normalizeNhisContinue({ enabled: false }, 55), null);
  const n = I.normalizeNhisContinue({ enabled: true, startAge: 56, startMonth: 99, monthlyAvgWage: -5, burdenPct: 100 }, 55);
  assert.strictEqual(n.startIdx, 12 + 11); assert.strictEqual(n.endIdx - n.startIdx, 36); assert.strictEqual(n.wage, 0); assert.strictEqual(n.burden, 1);
  assert.strictEqual(I.normalizeNhisContinue({ enabled: true, burdenPct: 50 }, 55).burden, 0.5);
});

test("꺼져 있으면 기존 결과와 같다", () => {
  const a = mk(null), b = mk({ enabled: false });
  assert.strictEqual(JSON.stringify(a.yearlyRecords.map((r) => r.nhis)), JSON.stringify(b.yearlyRecords.map((r) => r.nhis)));
  assert.strictEqual(at(a, 56).nhisContinue, null);
});

test("임의계속 보험료 = 평균 보수월액 × 7.19% × 부담 비율 × (1+장기요양)", () => {
  const sim = mk({ startAge: 55, startMonth: 0, monthlyAvgWage: 5, burdenPct: 50 });
  const r = at(sim, 56);
  close(r.nhisContinue.contMonthly, 5 * RATE.nhisRate / 100 * 0.5 * (1 + RATE.ltciRateOfNhis / 100), 1e-12);
  close(r.nhis, r.nhisContinue.contMonthly, 1e-12); // 36개월 안: 전 구간 임의계속
});

test("36개월 이후에는 지역가입자 보험료로 돌아가고 구간 걸침은 개월 비율로 섞는다", () => {
  const loc = mk(null), c = mk({ startAge: 55, startMonth: 0, monthlyAvgWage: 5, burdenPct: 50 });
  assert.strictEqual(at(c, 58).nhisContinue, null);              // 55~57세(36개월) 이후
  close(at(c, 58).nhis, at(loc, 58).nhis, 1e-12);
  const half = mk({ startAge: 55, startMonth: 6, monthlyAvgWage: 5, burdenPct: 50 }); // 6월 시작 → 55세 6개월, 56·57세 12개월, 58세 6개월
  assert.strictEqual(at(half, 55).nhisContinue.months, 6);
  assert.strictEqual(at(half, 58).nhisContinue.months, 6);
  const r = at(half, 58);
  close(r.nhis, (6 * r.nhisContinue.contMonthly + 6 * r.nhisContinue.localMonthly) / 12, 1e-12);
});

test("본인 부담 100%는 50%의 두 배, 상·하한 적용", () => {
  const a = mk({ monthlyAvgWage: 5, burdenPct: 50 }), b = mk({ monthlyAvgWage: 5, burdenPct: 100 });
  close(at(b, 56).nhisContinue.contMonthly, 2 * at(a, 56).nhisContinue.contMonthly, 1e-12);
  close(mk({ monthlyAvgWage: 0, burdenPct: 100 }).yearlyRecords[1].nhisContinue.contMonthly, 0.02016 * (1 + RATE.ltciRateOfNhis / 100), 1e-12);
  // 입력 상한(월 1억원)에서도 보험료 상한(월 918만원)을 넘지 않는다
  const hi = mk({ monthlyAvgWage: 100, burdenPct: 100 }).yearlyRecords[1].nhisContinue.contMonthly;
  assert.ok(hi <= 9.18348 * (1 + RATE.ltciRateOfNhis / 100) + 1e-9);
});

test("직장 근무 중에는 적용하지 않는다(4대보험)", () => {
  const sim = mk({ startAge: 55, startMonth: 0 }, { work: true });
  assert.strictEqual(at(sim, 56).nhisContinue, null);
});

test("임의계속 페이지(nhis.js)와 같은 보험료 공식", () => {
  const N = sb.SimulatorNhis;
  const r = N.calcNhis({ retireMonth: 3, monthlySalary: 500, houseMarket: 0 });
  const sim = mk({ monthlyAvgWage: 5, burdenPct: 50 });
  close(r.optMonthly50 / 100, at(sim, 56).nhisContinue.contMonthly, 1e-9); // 만원 → 백만원
});

test("공유 링크: nhisContinue를 정리하고 일부 필드만 있어도 채우지 않는다", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const out = S._test.sanitize({ nhisContinue: { enabled: true, startAge: 999, burdenPct: 80, evil: 1 } });
  assert.strictEqual(out.nhisContinue.startAge, 100); assert.strictEqual(out.nhisContinue.burdenPct, 100);
  assert.ok(!("evil" in out.nhisContinue) && !("monthlyAvgWage" in out.nhisContinue));
});
