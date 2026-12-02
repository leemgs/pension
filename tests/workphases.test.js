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
const J = (v) => JSON.parse(JSON.stringify(v));
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

test("기본 구간만 있을 때 기존 동작과 같다", () => {
  const ei = { enabled: true, startAge: 56, workYears: 5, monthlyGrossSalary: 2.5, phases: [] };
  assert.deepStrictEqual(J(I.earnedGrossAt(ei, 55)), { gross: 0, employed: false });
  assert.deepStrictEqual(J(I.earnedGrossAt(ei, 56)), { gross: 2.5, employed: true });
  assert.deepStrictEqual(J(I.earnedGrossAt(ei, 60)), { gross: 2.5, employed: true });
  assert.deepStrictEqual(J(I.earnedGrossAt(ei, 61)), { gross: 0, employed: false });
  assert.deepStrictEqual(J(I.earnedGrossAt({ ...ei, enabled: false }, 58)), { gross: 0, employed: false });
});

test("단계별 구간: 쉬는 기간과 소득 감소를 표현한다", () => {
  const ei = { enabled: true, startAge: 56, workYears: 0, monthlyGrossSalary: 0, phases: [
    { startAge: 56, years: 3, monthlyGross: 3, change: 0 },
    { startAge: 60, years: 2, monthlyGross: 1.5, change: 0 },
  ] };
  assert.strictEqual(I.earnedGrossAt(ei, 58).gross, 3);
  assert.deepStrictEqual(J(I.earnedGrossAt(ei, 59)), { gross: 0, employed: false }); // 쉬는 해
  assert.strictEqual(I.earnedGrossAt(ei, 60).gross, 1.5);
  assert.strictEqual(I.earnedGrossAt(ei, 62).gross, 0);
});

test("겹치는 구간은 월 급여를 더하고 연 증감률은 구간 시작부터 적용한다", () => {
  const ei = { enabled: true, startAge: 56, workYears: 5, monthlyGrossSalary: 2, phases: [{ startAge: 58, years: 2, monthlyGross: 1, change: 10 }] };
  close(I.earnedGrossAt(ei, 58).gross, 3);
  close(I.earnedGrossAt(ei, 59).gross, 2 + 1.1);
});

test("비정상 값은 보정되고 구간은 최대 10개다", () => {
  const ph = []; for (let i = 0; i < 15; i++) ph.push({ startAge: 50 + i, years: 1, monthlyGross: 1, change: 0 });
  assert.strictEqual(I.earnedSegments({ enabled: true, workYears: 0, phases: ph }).length, 10);
  const segs = I.earnedSegments({ enabled: true, workYears: 0, phases: [{ startAge: "x", years: 5, monthlyGross: -3, change: 999 }, null, { years: 0 }, "abc"] });
  assert.strictEqual(segs.length, 1);
  assert.strictEqual(segs[0].monthly, 0);
  assert.strictEqual(segs[0].change, 30);
});

test("시뮬레이션: 단계별 재취업이 무소득보다 자산을 오래 간다", () => {
  const mk = (phases) => {
    const st = E.createDefaultState();
    st.meta.currentAge = 55; st.meta.endAge = 95;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.earnedIncome, { enabled: true, workYears: 0, phases });
    Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 400, currentPrincipalRatio: 100, priceReturnRate: 3, dividendRate: 3, cifMode: "auto" });
    Object.assign(st.target, { enabled: true, netMonthly: 2.5, startAge: 55, basis: "real" });
    return E.runSimulation(st);
  };
  const none = mk([]), work = mk([{ startAge: 56, years: 5, monthlyGross: 2.5, change: 0 }]);
  assert.ok(work.summary.shortfallYears <= none.summary.shortfallYears);
  assert.ok(work.yearlyRecords.find((r) => r.age === 57).salaryNet > 0);
  assert.strictEqual(none.yearlyRecords.find((r) => r.age === 57).salaryNet, 0);
});

test("공유 링크: phases를 정리해(개수·범위 제한) 통과시킨다", () => {
  const S = sb.SimulatorShare || sb.ShareLink || Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const san = S._test.sanitize;
  const many = []; for (let i = 0; i < 20; i++) many.push({ startAge: 60, years: 1, monthlyGross: 1, change: 0 });
  const out = san({ assets: { earnedIncome: { phases: many } } });
  assert.strictEqual(out.assets.earnedIncome.phases.length, 10);
  const bad = san({ assets: { earnedIncome: { phases: [{ startAge: 999, years: -5, monthlyGross: 1e9, change: "x", __proto__: { x: 1 } }, "bad"] } } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(bad.assets.earnedIncome.phases)), [{ startAge: 110, years: 0, monthlyGross: 100, change: 0 }]);
});
