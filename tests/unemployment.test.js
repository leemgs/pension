const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share", "cases"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, I = E._internal;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);
const J = (v) => JSON.parse(JSON.stringify(v));
const un = (o) => ({ enabled: true, startAge: 55, startMonth: 1, monthlyAvgWage: 5, insuredYears: 25, eligible: true, reemployMonths: 0, ...o });

test("소정급여일수: 50세 이상과 미만 표", () => {
  const d = (a, y) => I.unemploymentDays(a, y);
  assert.deepStrictEqual([0.5, 1, 3, 5, 10].map((y) => d(true, y)), [120, 180, 210, 240, 270]);
  assert.deepStrictEqual([0.5, 1, 3, 5, 10].map((y) => d(false, y)), [120, 150, 180, 210, 240]);
  assert.strictEqual(d(true, 2.99), 180); assert.strictEqual(d(true, 9.99), 240);
});

test("지급액: 평균임금 60%, 상한 68,100원·하한 66,048원", () => {
  const hi = I.planUnemployment(un({ monthlyAvgWage: 5 }), 55);
  assert.strictEqual(hi.capped, "upper"); close(hi.daily, 0.0681);
  close(hi.total, 0.0681 * 270); assert.strictEqual(hi.days, 270);
  const lo = I.planUnemployment(un({ monthlyAvgWage: 1.5 }), 55);
  assert.strictEqual(lo.capped, "lower"); close(lo.daily, 0.066048);
  // 상·하한 사이: 일액 = 월급×12/365×0.6 이 그대로 적용되는 구간은 현행 상·하한이 거의 붙어 있어 거의 없음(상한 − 하한 ≈ 2,052원)
  const mid = I.planUnemployment(un({ monthlyAvgWage: 3.45 }), 55);
  close(mid.rawDaily, 3.45 * 12 / 365 * 0.6);
});

test("지급 일정: 시작 월부터 30일 단위, 마지막 달은 남은 일수", () => {
  const p = I.planUnemployment(un({ startAge: 56, startMonth: 2, insuredYears: 5 }), 55); // 50세 이상 5년 → 240일 = 8개월
  assert.strictEqual(p.days, 240);
  assert.strictEqual(p.startIdx, 12 + 2);
  const idx = Object.keys(p.payments).map(Number).sort((a, b) => a - b);
  assert.deepStrictEqual(idx, [14, 15, 16, 17, 18, 19, 20, 21]);
  close(p.payments[14], 30 * p.daily);
  const q = I.planUnemployment(un({ insuredYears: 1, startAge: 40 }), 40); // 50세 미만 1년 → 150일 = 5개월
  assert.strictEqual(q.days, 150);
  close(Object.values(q.payments).reduce((a, b) => a + b, 0), 150 * q.daily);
  const odd = I.planUnemployment(un({ insuredYears: 1, startAge: 40, monthlyAvgWage: 5 }), 40);
  assert.strictEqual(Object.keys(odd.payments).length, 5);
});

test("자격 없음: 꺼짐·자격 미충족·피보험 180일 미만은 지급 없음", () => {
  assert.strictEqual(I.planUnemployment({ enabled: false }), null);
  assert.strictEqual(I.planUnemployment(null), null);
  assert.strictEqual(I.planUnemployment(un({ eligible: false }), 55).total, 0);
  assert.strictEqual(I.planUnemployment(un({ insuredYears: 0.3 }), 55).eligible, false);
});

test("조기 재취업: 절반 이상 남기면 남은 급여의 50% 수당, 아니면 지급만 중단", () => {
  const a = I.planUnemployment(un({ reemployMonths: 3 }), 55); // 270일, 3개월(90일) 지급, 남은 180일 ≥ 135
  close(a.lump, 180 * a.daily * 0.5);
  close(a.total, 90 * a.daily + a.lump);
  assert.strictEqual(Object.keys(a.payments).length, 4); // 3개월 + 수당
  const b = I.planUnemployment(un({ reemployMonths: 6 }), 55); // 남은 90일 < 135 → 수당 없음
  assert.strictEqual(b.lump, 0);
  close(b.total, 180 * b.daily);
  const c = I.planUnemployment(un({ reemployMonths: 11 }), 55); // 소정급여 9개월보다 길면 끝까지 수급
  close(c.total, 270 * c.daily);
});

test("시뮬레이션: 실업급여는 총수입에 더해지고 세금은 늘지 않는다", () => {
  const mk = (u) => {
    const st = E.createDefaultState();
    st.meta.currentAge = 55; st.meta.endAge = 70; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 300, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
    st.target.enabled = false;
    if (u) st.unemployment = u;
    return E.runSimulation(st);
  };
  const base = mk(null), withUi = mk(un({}));
  const r0 = base.yearlyRecords[0], r1 = withUi.yearlyRecords[0];
  close(r1.unemployment * 12, 0.0681 * 270, 1e-9);
  close(r1.grossCif - r0.grossCif, r1.unemployment, 1e-9);
  close(r1.tax, r0.tax, 1e-12); close(r1.nhis, r0.nhis, 1e-12);
  assert.strictEqual(withUi.yearlyRecords[1].unemployment, 0);
});

test("공유 링크: unemployment를 정리하고 일부 필드만 있어도 채우지 않는다", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const out = S._test.sanitize({ unemployment: { enabled: true, startAge: 999, monthlyAvgWage: 1e9, reemployMonths: 99, evil: 1 } });
  assert.strictEqual(out.unemployment.startAge, 100); assert.strictEqual(out.unemployment.monthlyAvgWage, 100); assert.strictEqual(out.unemployment.reemployMonths, 11);
  assert.ok(!("evil" in out.unemployment) && !("insuredYears" in out.unemployment));
});

test("실업급여 사례: 무소득 사례보다 목표 미달이 줄고 합계가 맞다", () => {
  const C = sb.SimulatorCases;
  const run = (id) => E.runSimulation(C.get(id).build(E));
  const base = run("retire55-base"), ui = run("retire55-ui");
  assert.ok(ui.summary.shortfallYears <= base.summary.shortfallYears);
  const got = ui.yearlyRecords.reduce((a, r) => a + r.unemployment * 12, 0);
  close(got, 0.0681 * 270, 1e-9);
});
