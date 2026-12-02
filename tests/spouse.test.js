const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, I = E._internal;
const close = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

function mk(spouse, opts = {}) {
  const st = E.createDefaultState();
  st.meta.currentAge = 55; st.meta.endAge = 90; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: opts.stock || 600, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0, cifMode: "auto" });
  Object.assign(st.assets.nationalPension, { enabled: true, startAge: 65, baseAge: 65, monthlyAmountAtStart: 1.3, linkToInflation: false, customGrowthRate: 0 });
  Object.assign(st.target, { enabled: !!opts.target, netMonthly: 3, startAge: 55, basis: "nominal" });
  if (spouse) st.spouse = { ...E.createDefaultState().spouse, enabled: true, ...spouse };
  return st;
}
const run = (st) => E.runSimulation(st);
const at = (sim, a) => sim.yearlyRecords.find((r) => r.age === a);

test("배우자 모드가 꺼져 있으면 결과가 기존과 같다", () => {
  const a = run(mk(null)), b = run({ ...mk(null), spouse: { ...E.createDefaultState().spouse, enabled: false, np: { enabled: true, startAge: 65, monthlyAmountAtStart: 9 } } });
  assert.strictEqual(JSON.stringify(a.yearlyRecords.map((r) => [r.grossCif, r.netCif, r.totalCost])), JSON.stringify(b.yearlyRecords.map((r) => [r.grossCif, r.netCif, r.totalCost])));
  assert.strictEqual(at(a, 70).spouse, null);
});

test("정규화: 범위 보정과 꺼짐", () => {
  assert.strictEqual(I.normalizeSpouse({ enabled: false }), null);
  assert.strictEqual(I.normalizeSpouse(null), null);
  const n = I.normalizeSpouse({ enabled: true, ageDiff: 99, np: { startAge: 10, monthlyAmountAtStart: -3 }, nhisMode: "x" });
  assert.strictEqual(n.ageDiff, 20); assert.strictEqual(n.npStartAge, 60); assert.strictEqual(n.npMonthly, 0); assert.strictEqual(n.nhisMode, "regional");
});

test("배우자 국민연금: 배우자 나이 기준으로 시작하고 총수입에 더해진다", () => {
  const sim = run(mk({ ageDiff: -3, np: { enabled: true, startAge: 65, monthlyAmountAtStart: 0.8, linkToInflation: false, taxableRatio: 90 } }));
  // 배우자가 3살 어리므로 본인 68세에 배우자 65세 → 연금 시작
  assert.strictEqual(at(sim, 67).spouse.np, 0);
  close(at(sim, 68).spouse.np, 0.8);
  const base = run(mk(null));
  assert.ok(at(sim, 70).grossCif > at(base, 70).grossCif + 0.7);
});

test("배우자 연금소득세: 연 960만원: 연금소득공제·기본공제 후 6% 구간 세금을 손계산과 맞춘다", () => {
  const sim = run(mk({ np: { enabled: true, startAge: 60, monthlyAmountAtStart: 0.8, linkToInflation: false, taxableRatio: 90 }, ageDiff: 0 }));
  // 연 9.6백만원 × 0.9 = 8.64 → 연금소득공제 4.9+(8.64−7)×0.2=5.228, 기본공제 1.5 → 과세표준 1.912 → ×6%×1.1
  close(at(sim, 62).spouse.tax, (1.912 * 0.06 * 1.1) / 12, 1e-9);
  // 월 3백만원 → 연 36 × 0.9 = 32.4: 세금 발생
  const big = run(mk({ np: { enabled: true, startAge: 60, monthlyAmountAtStart: 3, linkToInflation: false, taxableRatio: 90 }, ageDiff: 0 }));
  assert.ok(at(big, 62).spouse.tax > 0);
});

test("배우자 건강보험: 지역 세대원은 최저보험료 이상, 피부양자는 0원", () => {
  const reg = run(mk({ np: { enabled: true, startAge: 70, monthlyAmountAtStart: 0.5, linkToInflation: false, taxableRatio: 90 }, nhisMode: "regional", ageDiff: 0 }));
  assert.ok(at(reg, 60).spouse.nhis > 0.019);
  const dep = run(mk({ nhisMode: "dependent", ageDiff: 0 }));
  assert.strictEqual(at(dep, 60).spouse.nhis, 0);
});

test("배우자 재직 중: 4대보험이 반영되고 본인은 피부양자로 건강보험료가 0원이 된다", () => {
  const withWork = run(mk({ ageDiff: 0, work: { enabled: true, startAge: 55, workYears: 5, monthlyGrossSalary: 3 } }));
  const r = at(withWork, 57);
  assert.ok(r.spouse.work > 2.9 && r.spouse.fourMajor > 0 && r.spouse.tax > 0);
  assert.strictEqual(r.spouse.primaryDependent, true);
  assert.strictEqual(r.nhis, r.spouse.fourMajor); // 본인 건보료 0 + 배우자 직장 보험료
  assert.strictEqual(at(withWork, 61).spouse.work, 0);
  assert.strictEqual(at(withWork, 61).spouse.primaryDependent, false);
});

test("고액 재산이면 피부양자가 되지 못한다", () => {
  const st = mk({ ageDiff: 0, work: { enabled: true, startAge: 55, workYears: 5, monthlyGrossSalary: 3 } });
  Object.assign(st.assets.housing, { enabled: true, currentMarketPrice: 2000, officialPriceRatio: 69, useReverseMortgage: false });
  assert.strictEqual(at(run(st), 57).spouse.primaryDependent, false);
});

test("목표 CIF 모드: 배우자 소득만큼 본인 자산 인출이 줄어 자산이 더 오래 간다", () => {
  const a = run(mk(null, { target: true, stock: 500 }));
  const b = run(mk({ ageDiff: 0, np: { enabled: true, startAge: 60, monthlyAmountAtStart: 1, linkToInflation: false, taxableRatio: 90 } }, { target: true, stock: 500 }));
  assert.ok(b.summary.shortfallYears <= a.summary.shortfallYears);
  assert.ok(at(b, 66).stock < at(a, 66).stock); // 본인 자산 인출(배당+매각)이 줄어듦
});

test("공유 링크·상태 병합: spouse 키 허용과 범위 제한", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const out = S._test.sanitize({ spouse: { enabled: true, ageDiff: 999, np: { startAge: 999, monthlyAmountAtStart: 1e9 }, work: { monthlyGrossSalary: -5 }, nhisMode: "evil", __proto__: { x: 1 } } });
  assert.strictEqual(out.spouse.enabled, true);
  assert.ok(out.spouse.ageDiff <= 20 && out.spouse.np.startAge <= 70 && out.spouse.np.monthlyAmountAtStart <= 20 && out.spouse.work.monthlyGrossSalary >= 0);
  assert.strictEqual(out.spouse.nhisMode, "regional");
});

test("공유 링크: 일부 필드만 있는 diff는 없는 필드를 채우지 않는다", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const out = S._test.sanitize({ spouse: { work: { startAge: 53 } } });
  assert.deepStrictEqual(Object.keys(out.spouse), ["work"]);
  assert.deepStrictEqual(Object.keys(out.spouse.work), ["startAge"]);
});

test("공유 링크 왕복: 부부 합산 사례가 그대로 복원된다", async () => {
  const sb2 = { console, CompressionStream, DecompressionStream, Response, TextEncoder, TextDecoder, btoa, atob, Buffer };
  sb2.globalThis = sb2; sb2.window = sb2; vm.createContext(sb2);
  for (const f of ["taxrates", "engine", "share", "cases"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb2);
  const E2 = sb2.SimulatorEngine, S = sb2.SimulatorShare || Object.values(sb2).find((v) => v && v.encodeState && v.decodeState);
  const st = sb2.SimulatorCases.get("retire55-couple").build(E2), def = E2.createDefaultState();
  const dec = await S.decodeState(await S.encodeState(st, def, {}), def);
  const flat = (o) => JSON.stringify(JSON.parse(JSON.stringify(o)), (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
  assert.strictEqual(flat(dec.spouse), flat(st.spouse));
  assert.strictEqual(E2.runSimulation(dec).summary.shortfallYears, E2.runSimulation(st).summary.shortfallYears);
});
