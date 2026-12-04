// 한눈에 보기(overview.js): 그래프가 기준값 표를 그대로 읽는지, 실수령액 비교가 맞는지
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "overview"]) vm.runInContext(fs.readFileSync(path.join(docs, f + ".js"), "utf8"), sb);
const TR = sb.SimulatorTaxRates, OV = sb.SimulatorOverview, E = sb.SimulatorEngine;

test("그래프 값은 taxrates.js 연도별 표와 같고, 가정값만 점선 표시", () => {
  const defs = OV.seriesDefs(TR);
  const ltci = defs.find((d) => d.id === "ltci").series[0].points;
  assert.deepStrictEqual(ltci.map((p) => p.v), TR.list().slice().sort().map((y) => TR.years[y].ltciRateOfNhis));
  assert.ok(ltci.every((p) => !p.est)); // 2027 장기요양은 확정
  const min = defs.find((d) => d.id === "nhisMin").series[0].points;
  assert.strictEqual(min.find((p) => p.year === 2027).est, true);
  assert.strictEqual(min.find((p) => p.year === 2026).est, false);
  const ub = defs.find((d) => d.id === "ub").series;
  assert.strictEqual(ub[1].points.find((p) => p.year === 2027).est, true);  // 상한 2027 가정
  assert.strictEqual(ub[0].points.find((p) => p.year === 2027).v, 68480);   // 하한 2027
  const svg = OV.lineChart(defs[0]);
  assert.match(svg, /^<svg viewBox="0 0 320 170" role="img" aria-label="장기요양보험료율/);
});

test("가정한 구간은 점선 선분과 빈 점으로 그린다", () => {
  const def = OV.seriesDefs(TR).find((d) => d.id === "nhisMin");
  const svg = OV.lineChart(def);
  assert.strictEqual((svg.match(/class="ov-line ov-est"/g) || []).length, 1);
  assert.strictEqual((svg.match(/class="ov-dot ov-est"/g) || []).length, 1);
});

test("기준 연도 비교: 2027 요율이면 장기요양 인상으로 은퇴 후 실수령액이 줄어든다", () => {
  const st = E.createDefaultState();
  const c = OV.compareRateYears(E, st, 2026, 2027);
  assert.ok(c.rows.length > 10);
  assert.ok(c.totalDiff < 0, "합계 차이가 음수여야 함: " + c.totalDiff);
  const sum = c.rows.reduce((s, r) => s + r.diff * 12, 0);
  assert.ok(Math.abs(sum - c.totalDiff) < 1e-6);
  const same = OV.compareRateYears(E, st, 2026, 2026);
  assert.ok(same.rows.every((r) => Math.abs(r.diff) < 1e-9));
  assert.match(OV.diffBars(c), /^<svg viewBox="0 0 680 190"/);
});

test("첫 화면 요약 카드: 실수령액·자금 유지·부담률·기준값 상태·연말 할 일", () => {
  const st = E.createDefaultState();
  const sim = E.runSimulation(JSON.parse(JSON.stringify(st)));
  const now = new Date(2026, 11, 4, 9);
  const cards = OV.dashboardCards(sim, st, TR, now, null);
  assert.strictEqual(cards.map((c) => c.id).join(","), "net,life,burden,rates,yearend");
  assert.match(cards[0].value, /만원$/);
  assert.strictEqual(cards.find((c) => c.id === "rates").level, "ok"); // 기본 플랜은 최신 요율
  const old = JSON.parse(JSON.stringify(st)); old.taxConfig.rateYear = 2025;
  assert.strictEqual(OV.dashboardCards(sim, old, TR, now, null).find((c) => c.id === "rates").level, "warn");
  const ye = { daysLeft: 27, checklist: [{ level: "todo" }, { level: "info" }] };
  assert.strictEqual(OV.dashboardCards(sim, st, TR, now, ye).find((c) => c.id === "yearend").value, "1개 남음");
  for (const t of OV.TASKS) for (const [href] of t.links) assert.ok(fs.existsSync(path.join(docs, href)), href);
});
