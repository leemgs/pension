// 가이드 3-7 건강보험료 절감 사례: 계좌 종류와 배당 규모가 건보료·세금·실수령에 미치는 효과를 공식으로 검증
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console, setTimeout };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "cases", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
const E = sb.SimulatorEngine, C = sb.SimulatorCases, A = sb.SimulatorAnalysis, TR = sb.SimulatorTaxRates;
const clone = (o) => JSON.parse(JSON.stringify(o));
const run = (id) => E.runSimulation(clone(C.get(id).build(E)));
const avg = (r, k) => r.yearlyRecords.reduce((a, x) => a + x[k], 0) / r.yearlyRecords.length;
const near = (a, b, msg, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${msg || ""} 기대 ${b}, 실제 ${a}`);

const rates = TR.get(TR.latest);
const nhisFor = (annualDividend) => (annualDividend / 12) * (rates.nhisRate / 100) * (1 + rates.ltciRateOfNhis / 100); // 소득 부분 건보료 + 장기요양
const MIN_PREMIUM = (rates.nhisMinMonthly / 1e6) * (1 + rates.ltciRateOfNhis / 100); // 소득 최저보험료(기준 연도 값) + 장기요양

test("일반 계좌 배당이 연 1,000만원을 넘으면 전액이 건보료 소득에 반영된다 (공식과 일치)", () => {
  near(avg(run("nhis-general"), "nhis"), nhisFor(13.5), "일반 계좌 1,350만원");
  near(avg(run("nhis-div-over"), "nhis"), nhisFor(10.5), "1,050만원");
  near(avg(run("nhis-div-below"), "nhis"), MIN_PREMIUM, "950만원은 최저 보험료");
});

test("1,000만원 선을 넘는 순간 건강보험료가 한 번에 뛰어오른다", () => {
  const jump = avg(run("nhis-div-over"), "nhis") - avg(run("nhis-div-below"), "nhis");
  near(jump, nhisFor(10.5) - MIN_PREMIUM, "점프 폭");
  assert.ok(jump > 0.04 && jump < 0.06, `월 약 5만원: ${jump}`);
});

test("같은 3억원·4.5% 수익이라도 연금계좌 인출이 건보료·세금·실수령에서 모두 유리하다", () => {
  const g = run("nhis-general"), p = run("nhis-pension");
  near(avg(p, "nhis"), MIN_PREMIUM, "연금계좌는 건보료 최저");
  assert.ok(avg(p, "nhis") < avg(g, "nhis") * 0.3);
  assert.ok(avg(p, "tax") < avg(g, "tax") * 0.5, "연금소득세 5.5%가 배당소득세 15.4%보다 낮다");
  assert.ok(avg(p, "netCif") > avg(g, "netCif") + 0.1, "월 실수령이 10만원 넘게 많다");
  // 세전 수령액은 비슷하다(수익률 가정이 같음)
  assert.ok(Math.abs(avg(p, "grossCif") - avg(g, "grossCif")) < 0.05);
});

test("사적연금 건보료 포함 옵션을 켜면 연금계좌의 이점이 줄어든다(옵션 연동)", () => {
  const st = C.get("nhis-pension").build(E);
  st.taxConfig.includePrivatePensionInNHIS = true;
  const r = E.runSimulation(clone(st));
  assert.ok(avg(r, "nhis") > MIN_PREMIUM + 0.01, "포함 옵션이면 건보료가 올라감");
});

test("사례 check 통과와 비교 표 지표(avgNhis·avgTaxMonthly)", () => {
  for (const id of ["nhis-general", "nhis-pension", "nhis-div-below", "nhis-div-over"]) {
    const c = C.get(id), r = c.check(run(id));
    assert.strictEqual(r.ok, true, `${id}: ${r.text}`);
    assert.ok(/월평균 건강보험료 .*만원 · 세금 .*만원 · 세후 실수령 .*만원/.test(r.text));
  }
  const s = A.summarizeScenario(E, C.get("nhis-general").build(E));
  near(s.avgNhis, nhisFor(13.5)); assert.ok(s.avgTaxMonthly > 0.1);
});
