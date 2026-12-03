const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share", "basic", "cases"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, I = E._internal, B = sb.SimulatorBasicPension, C = sb.SimulatorCases;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

test("정규화: 꺼짐·0원·범위", () => {
  assert.strictEqual(I.normalizeBasicPension(null), null);
  assert.strictEqual(I.normalizeBasicPension({ enabled: false, monthly: 0.3 }), null);
  assert.strictEqual(I.normalizeBasicPension({ enabled: true, monthly: 0 }), null);
  const n = I.normalizeBasicPension({ enabled: true, startAge: 10, monthly: 99 });
  assert.strictEqual(n.startAge, 55); assert.strictEqual(n.monthly, 2); assert.strictEqual(n.link, true);
});

function mk(bp) {
  const st = E.createDefaultState();
  st.meta.currentAge = 60; st.meta.endAge = 80; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 300, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  st.target.enabled = false;
  if (bp) st.basicPension = { ...E.createDefaultState().basicPension, enabled: true, ...bp };
  return E.runSimulation(st);
}
const at = (sim, a) => sim.yearlyRecords.find((r) => r.age === a);

test("기초연금: 시작 나이부터 월 수령액이 총수입에 더해지고 세금·건보료는 그대로", () => {
  const a = mk(null), b = mk({ startAge: 65, monthly: 0.3, linkToInflation: false });
  assert.strictEqual(at(b, 64).basicPension, 0);
  close(at(b, 65).basicPension, 0.3);
  close(at(b, 70).grossCif - at(a, 70).grossCif, 0.3);
  close(at(b, 70).tax, at(a, 70).tax, 1e-12); close(at(b, 70).nhis, at(a, 70).nhis, 1e-12);
});

test("기초연금: 물가 연동이 켜지면 매년 늘어난다", () => {
  const st = E.createDefaultState();
  st.meta.currentAge = 60; st.meta.endAge = 80; st.meta.inflationRate = 2; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 300, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  st.basicPension = { enabled: true, startAge: 65, monthly: 0.3, linkToInflation: true };
  const sim = E.runSimulation(st);
  assert.ok(at(sim, 70).basicPension > at(sim, 66).basicPension);
});

test("자동 판정: 보통 자산 가구는 수급 대상, 자산이 많은 가구는 아님", () => {
  const modest = C.get("retire55-bp-off").build(E);
  const m = B.estimateFromState(E, modest, 65);
  assert.ok(m.res.eligible);
  assert.ok(m.res.recognized < 247 && m.res.recognized > 100);
  assert.ok(m.res.linkRisk); // 국민연금 월 110만원 > 52.5만원
  const rich = C.get("retire55-base").build(E);
  assert.ok(!B.estimateFromState(E, rich, 65).res.eligible);
  assert.strictEqual(B.estimateFromState(E, modest, 120), null);
});

test("자동 판정은 입력 상태를 바꾸지 않는다", () => {
  const st = C.get("retire55-bp-off").build(E);
  const before = JSON.stringify(st);
  B.estimateFromState(E, st, 65);
  assert.strictEqual(JSON.stringify(st), before);
});

test("기초연금 사례: 반영하면 목표 미달이 늦게 시작된다", () => {
  const run = (id) => E.runSimulation(C.get(id).build(E));
  const off = run("retire55-bp-off"), on = run("retire55-bp-on");
  assert.ok(on.summary.firstShortfallAge > off.summary.firstShortfallAge);
  assert.ok(on.summary.shortfallYears < off.summary.shortfallYears);
  assert.ok(at(on, 70).basicPension > 0);
});

test("공유 링크: basicPension 정리", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const out = S._test.sanitize({ basicPension: { enabled: true, startAge: 1, monthly: 99, evil: 1 } });
  assert.strictEqual(out.basicPension.startAge, 55); assert.strictEqual(out.basicPension.monthly, 2);
  assert.ok(!("evil" in out.basicPension) && !("linkToInflation" in out.basicPension));
});
