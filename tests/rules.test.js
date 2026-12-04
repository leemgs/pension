const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "severance", "nhis", "rules"]) vm.runInContext(fs.readFileSync(path.join(docs, f + ".js"), "utf8"), sb);
const R = sb.SimulatorRules;
const byId = (id) => R.rules.find((r) => r.id === id);

test("모든 항목에 값·기준 시점·근거·상태·변동성·사용처가 있다", () => {
  const ids = new Set();
  for (const r of R.rules) {
    assert.ok(!ids.has(r.id), "중복 id " + r.id); ids.add(r.id);
    for (const k of ["cat", "name", "value", "year"]) assert.ok(typeof r[k] === "string" && r[k].length > 0, r.id + "." + k);
    assert.ok(R.sources[r.src], r.id + " 근거 기관");
    assert.ok(R.status[r.status], r.id + " 상태");
    assert.ok(R.volatility[r.vol], r.id + " 변동성");
    assert.ok(Array.isArray(r.where) && r.where.length > 0, r.id + " 사용처");
  }
  assert.ok(R.rules.length >= 25);
});

test("공식이 아닌 항목(2차 자료·학습 자료)에는 재확인 안내가 있거나 상태 표시로 구분된다", () => {
  for (const r of R.rules) if (r.status === "guide") assert.ok(/확정 법령|확인/.test(r.note + r.value), r.id);
});

test("표의 보험료율이 코드(taxrates)의 2026년 값과 같다", () => {
  const t = sb.SimulatorTaxRates.get(2026);
  assert.ok(byId("nhis-rate").value.includes(String(t.nhisRate)));
  assert.ok(byId("nhis-ltci").value.includes(String(t.ltciRateOfNhis)));
  assert.ok(byId("nhis-point").value.includes(String(t.nhisPointValue)));
  assert.ok(byId("np-rate").value.includes(String(t.npEmployeeRate)));
});

test("표의 퇴직소득 공제 구간이 코드(severance)와 같다", () => {
  const S = sb.SimulatorSeverance;
  assert.strictEqual(S.tenureDeduction(10), 1500);
  assert.ok(byId("sev-tenure").value.includes("1,500만"));
  assert.strictEqual(Math.round(S.convertedDeduction(10000)), 6170);
  assert.ok(byId("sev-converted").value.includes("55%") && byId("sev-converted").value.includes("45%"));
});

test("월 최저 보험료는 연도별 값 하나로 통일되어 있다(시뮬레이터·임의계속 페이지·표)", () => {
  const TR = sb.SimulatorTaxRates, E = sb.SimulatorEngine;
  assert.strictEqual(TR.get(2025).nhisMinMonthly, 19780);
  assert.strictEqual(TR.get(2026).nhisMinMonthly, 20160);
  assert.strictEqual(sb.SimulatorNhis.LOW, TR.get(TR.latest).nhisMinMonthly / 1e4); // 만원 단위
  assert.strictEqual(TR.minPremium({ rateYear: 2026 }), 0.02016);
  assert.strictEqual(TR.minPremium({ rateYear: 2025 }), 0.01978);
  // 예전 저장본(rateYear 없음)은 당시 값 19,780원을 유지
  const tc = { nhisRate: 7.09 };
  E.migrateTaxConfig(tc);
  assert.strictEqual(TR.minPremium(tc), 0.01978);
  const r = byId("nhis-min");
  assert.ok(r.value.includes("20,160") && r.status === "official");
});

test("건보 상한은 연도별 고시값을 쓴다(시뮬레이터·퇴직 후 건강보험 페이지 공통)", () => {
  const TR = sb.SimulatorTaxRates;
  assert.strictEqual(TR.get(2024).nhisCapMonthly, 8481420);
  assert.strictEqual(TR.get(2025).nhisCapMonthly, 9008340);
  assert.strictEqual(TR.get(2026).nhisCapMonthly, 9183480);
  assert.strictEqual(TR.capPremium({ rateYear: 2025 }), 9.00834);
  assert.strictEqual(TR.capPremium({}), 9.18348); // 기준 연도 없으면 최신 연도
  assert.strictEqual(sb.SimulatorNhis.CAP, 918.348);
  assert.ok(byId("nhis-cap").value.includes("9,183,480") && byId("nhis-cap").status === "official");
});

test("구직급여 상·하한은 이직 연도 값을 쓴다", () => {
  const TR = sb.SimulatorTaxRates, E = sb.SimulatorEngine._internal;
  assert.deepStrictEqual([TR.unemployment(2025).upper, TR.unemployment(2025).lower], [0.066, 0.064192]);
  assert.deepStrictEqual([TR.unemployment(2026).upper, TR.unemployment(2026).lower], [0.0681, 0.066048]);
  assert.strictEqual(TR.unemployment(2027).lower, 0.06848);          // 10,700 × 8 × 80%
  assert.ok(TR.unemployment(2027).upper >= TR.unemployment(2027).lower); // 상한이 하한보다 낮아지지 않음
  assert.strictEqual(TR.unemployment(2040).year, 2027);              // 표 밖 연도는 가장 가까운 연도
  assert.strictEqual(TR.unemployment(2010).year, 2024);
  for (const y of Object.keys(TR.ubYears)) assert.ok(TR.ubYears[y].upper >= TR.ubYears[y].lower, y);
  const un = { enabled: true, startAge: 55, startMonth: 1, monthlyAvgWage: 5, insuredYears: 25, eligible: true, reemployMonths: 0 };
  // 기준 연도 2026, 시작 나이 53세 → 55세 이직은 2028년 → 2027년 값(표의 마지막 연도)
  const p = E.planUnemployment(un, 53, 2026);
  assert.strictEqual(p.year, 2027);
  assert.strictEqual(p.daily, 0.06848);
  const p26 = E.planUnemployment(un, 55, 2026);
  assert.strictEqual(p26.year, 2026);
  assert.strictEqual(p26.daily, 0.0681);
  // 2025년 이직 · 낮은 임금 → 2025년 하한
  const low = E.planUnemployment({ ...un, monthlyAvgWage: 2 }, 55, 2025);
  assert.strictEqual(low.daily, 0.064192);
  assert.strictEqual(low.capped, "lower");
});

test("2027년 장기요양 비율이 확정값 13.90%로 반영되어 있다", () => {
  const t = sb.SimulatorTaxRates.get(2027);
  assert.strictEqual(t.ltciRateOfNhis, 13.9);
  assert.ok(byId("nhis-ltci").value.includes("13.90%"));
  assert.ok(fs.readFileSync(path.join(docs, "assumptions.html"), "utf8").includes("<td>13.90%</td>"));
});

test("rules.html이 스크립트와 컨테이너를 가진다", () => {
  const html = fs.readFileSync(path.join(docs, "rules.html"), "utf8");
  assert.ok(html.includes('id="rulesBody"') && html.includes('src="rules.js"'));
  assert.ok(fs.readFileSync(path.join(docs, "nav.js"), "utf8").includes('href: "rules.html"'));
});
