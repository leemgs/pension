// 가이드 3-3 인출 전략 사례: 연 1,500만원 한도, 비과세 원금, 퇴직연금 연차 효과를 손계산과 비교
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console, setTimeout };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "cases", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
const E = sb.SimulatorEngine, C = sb.SimulatorCases;
const clone = (o) => JSON.parse(JSON.stringify(o));
const run = (id, mod) => { const st = C.get(id).build(E); if (mod) mod(st); return E.runSimulation(clone(st)); };
const tot = (r, k) => r.yearlyRecords.reduce((a, y) => a + y[k] * 12, 0);
const near = (a, b, msg, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${msg || ""} 기대 ${b}, 실제 ${a}`);

test("연 1,500만원 분할(20년): 연령별 저율 5.5%→4.4%를 손계산과 비교", () => {
  const r = run("wd-split");
  // 60~69세 10년 × 15 × 5.5% + 70~79세 10년 × 15 × 4.4% = 8.25 + 6.60
  near(tot(r, "tax"), 14.85, "총 세금");
  near(tot(r, "grossCif"), 300, "총 수령액");
  assert.ok(r.yearlyRecords.slice(0, 20).every((y) => y.chosenTaxRule.includes("저율")));
  near(r.yearlyRecords[0].tax * 12, 0.825); near(r.yearlyRecords[10].tax * 12, 0.66);
});

test("세액공제 안 받은 원금 50%: 과세 대상이 연 1,500만원으로 줄어 저율 구간에 머문다 (세금 8.25)", () => {
  const r = run("wd-nontax");
  near(tot(r, "grossCif"), 300);
  near(r.yearlyRecords[0].privateTaxableAnnual, 15, "과세 대상 합계");
  near(tot(r, "tax"), 8.25, "10년 × 15 × 5.5%");
  // 같은 연 3,000만원 인출인데 전액 과세(한도 초과)보다 세금이 절반 이하
  assert.ok(tot(r, "tax") < tot(run("wd-lump"), "tax") * 0.55);
  // 비과세 원금 100%면 세금 0
  const r100 = run("wd-nontax", (st) => { st.assets.pensionSavings.nonTaxablePrincipalRatio = 100; });
  near(tot(r100, "tax"), 0);
});

test("한도를 넘기면(연 3,000만원) 종합과세 등을 택해야 하고 세금이 늘며, 다른 소득이 있으면 차이가 훨씬 커진다", () => {
  const split = run("wd-split"), lump = run("wd-lump");
  assert.ok(!lump.yearlyRecords[0].chosenTaxRule.includes("저율"));
  assert.ok(tot(lump, "tax") > tot(split, "tax") + 1.5, `${tot(lump, "tax")} > ${tot(split, "tax")}`);
  const withNp = (id) => run(id, (st) => Object.assign(st.assets.nationalPension, { enabled: true, startAge: 60, baseAge: 60, applyDeferralRule: false, monthlyAmountAtStart: 1.5, linkToInflation: false, customGrowthRate: 0, taxableRatio: 100 }));
  const gapAlone = tot(lump, "tax") - tot(split, "tax");
  const gapWithNp = tot(withNp("wd-lump"), "tax") - tot(withNp("wd-split"), "tax");
  assert.ok(gapWithNp > gapAlone * 5, `국민연금이 있으면 차이 확대: ${gapWithNp} vs ${gapAlone}`);
});

test("퇴직연금 분할: 11년차부터 감면이 30%→40%로 커진다 (연 105만원 → 90만원)", () => {
  const r = run("wd-irp-long");
  for (let i = 0; i < 10; i++) near(r.yearlyRecords[i].tax * 12, 15 * 0.1 * 0.7, `${i + 1}년차`);
  for (let i = 10; i < 20; i++) near(r.yearlyRecords[i].tax * 12, 15 * 0.1 * 0.6, `${i + 1}년차`);
  near(tot(r, "tax"), 19.5);
  const mid = run("wd-irp-mid");
  for (let i = 0; i < 10; i++) near(mid.yearlyRecords[i].tax * 12, 30 * 0.1 * 0.7);
  near(tot(mid, "tax"), 21.0);
});

test("퇴직연금: 오래 나눠 받을수록 세율이 낮고(6.5% < 7.0%), 5년에 몰면 가장 높다", () => {
  const rate = (id) => tot(run(id), "tax") / tot(run(id), "grossCif");
  assert.ok(rate("wd-irp-long") < rate("wd-irp-mid") && rate("wd-irp-mid") < rate("wd-irp-short"));
  assert.ok(rate("wd-irp-short") > 0.08);
});

test("인출 전략 사례 6개의 check 통과·비교 링크·가이드 링크", () => {
  const ids = ["wd-split", "wd-lump", "wd-nontax", "wd-irp-long", "wd-irp-mid", "wd-irp-short"];
  for (const id of ids) {
    const c = C.get(id);
    assert.ok(c, id); assert.ok(c.guide.endsWith("#s3-3"));
    c.compare.split(",").forEach((x) => assert.ok(C.get(x), `${id}: ${x}`));
    const r = c.check(run(id));
    assert.strictEqual(r.ok, true, `${id}: ${r.text}`);
    assert.ok(/총 세금 .*만원/.test(r.text));
  }
});
