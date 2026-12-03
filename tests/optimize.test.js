const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console, setTimeout };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "cases"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, I = E._internal;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

test("인출 타임라인: 같은 계좌 조합 구간을 묶는다", () => {
  const recs = [
    { age: 55, stockSell: 1, ps: 0, irp: 0, dc: 0, priv: 0 },
    { age: 56, stockSell: 1, ps: 0, irp: 0, dc: 0, priv: 0 },
    { age: 57, stockSell: 0, ps: 1, irp: 1, dc: 0, priv: 0 },
    { age: 58, stockSell: 0, ps: 0, irp: 0, dc: 0, priv: 0 }, // 인출 없음 → 제외
    { age: 59, stockSell: 0, ps: 0, irp: 2, dc: 0, priv: 0 },
  ];
  const tl = JSON.parse(JSON.stringify(I.buildWithdrawalTimeline(recs)));
  assert.deepStrictEqual(tl.map((g) => [g.from, g.to, g.sources.join("+")]), [[55, 56, "주식 매각"], [57, 57, "연금저축+IRP"], [59, 59, "IRP"]]);
});

test("차이 설명: 세금·건보료는 줄어든 만큼 이득, 잔여재산은 늘어난 만큼 이득", () => {
  const base = { wealth: 100, totalTax: 50, totalNhis: 30, shortfallYears: 5 };
  const best = { wealth: 130, totalTax: 40, totalNhis: 32, shortfallYears: 2 };
  const d = Object.fromEntries(JSON.parse(JSON.stringify(I.explainCombo(best, base))).map((x) => [x.key, x.delta]));
  close(d.wealth, 30); close(d.tax, 10); close(d.nhis, -2); close(d.shortfall, 3);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(I.explainCombo(null, base))), []);
});

test("최적 조합 추천: 결과에 세금·건보료·타임라인이 들어 있고 추천 점수가 현재 이상이다", async () => {
  const st = sb.SimulatorCases.get("retire55-base").build(E);
  const res = await E.optimizeCombination(st, {});
  assert.ok(res.evaluated > 10);
  for (const it of [res.best, res.baseline, ...res.top]) {
    assert.ok(isFinite(it.totalTax) && it.totalTax >= 0, "totalTax");
    assert.ok(isFinite(it.totalNhis) && it.totalNhis >= 0, "totalNhis");
    assert.ok(Array.isArray(it.timeline));
  }
  assert.ok(res.best.score >= res.baseline.score - 1e-9);
  assert.ok(res.best.timeline.length > 0);
  // 결과를 다시 시뮬레이션해도 같은 총 세금(재현성)
  const again = JSON.parse(JSON.stringify(st));
  again.target.enabled = true; again.meta.valueMode = "nominal";
  again.target.priorityOrder = E.normalizeOrder(res.best.order);
  if (res.best.npAge !== null) again.assets.nationalPension.startAge = res.best.npAge;
  if (res.best.rm !== null) { if (res.best.rm < 0) again.assets.housing.useReverseMortgage = false; else { again.assets.housing.useReverseMortgage = true; again.assets.housing.rmStartAge = res.best.rm; } }
  const sim = E.runSimulation(again, { lite: true });
  close(sim.yearlyRecords.reduce((a, r) => a + r.tax * 12, 0), res.best.totalTax, 1e-6);
});

test("수령 시점 추천 UI 문구가 연결되어 있다", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "docs", "app.js"), "utf8");
  assert.ok(app.includes("연금 수령 순서·시기 추천 실행") && app.includes("explainCombo") && app.includes("인출 흐름"));
});
