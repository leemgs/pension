const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console, setTimeout };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "basic", "cases", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, A = sb.SimulatorAnalysis;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

function mk(sale) {
  const st = E.createDefaultState();
  st.meta.currentAge = 60; st.meta.endAge = 80; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 100, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  Object.assign(st.assets.housing, { enabled: true, currentMarketPrice: 1000, officialPriceRatio: 69, priceGrowthRate: 0, useReverseMortgage: false });
  st.target.enabled = false;
  if (sale) st.assets.housing.sale = { ...E.createDefaultState().assets.housing.sale, enabled: true, ...sale };
  return E.runSimulation(st);
}
const at = (sim, a) => sim.yearlyRecords.find((r) => r.age === a);

test("주택 매각: 다운사이징은 매각대금−새 집 값−비용만큼 주식 계좌에 들어가고 집값이 줄어든다", () => {
  const base = mk(null), s = mk({ age: 65, newPriceRatio: 60, costRate: 3, depositRatio: 0 });
  close(at(s, 65).housingSale, 1000 * 0.97 - 600);       // 370
  assert.strictEqual(at(s, 64).housingSale, 0); assert.strictEqual(at(s, 66).housingSale, 0);
  close(at(s, 66).balances.house, 600);
  close(at(s, 66).balances.stock - at(base, 66).balances.stock, 370);
  assert.ok(at(s, 70).balances.houseEquity < at(base, 70).balances.houseEquity);
});

test("월세 전환(새 집 0%, 보증금)은 매각대금에서 보증금을 빼고 집값이 0이 되며 재산세·건보 재산분이 사라진다", () => {
  const base = mk(null), s = mk({ age: 65, newPriceRatio: 0, costRate: 0, depositRatio: 10 });
  close(at(s, 65).housingSale, 1000 - 100);
  assert.strictEqual(at(s, 66).balances.house, 0);
  assert.ok(at(s, 66).nhis < at(base, 66).nhis);
  assert.ok(at(s, 66).totalCost < at(base, 66).totalCost);
});

test("주택연금에 이미 가입한 뒤에는 매각하지 않고, 꺼져 있으면 아무 일도 없다", () => {
  const st = E.createDefaultState();
  st.meta.currentAge = 60; st.meta.endAge = 80; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 100, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  Object.assign(st.assets.housing, { enabled: true, currentMarketPrice: 1000, useReverseMortgage: true, rmStartAge: 62, sale: { enabled: true, age: 65, newPriceRatio: 50, costRate: 3, depositRatio: 0 } });
  st.target.enabled = false;
  const sim = E.runSimulation(st);
  assert.strictEqual(sim.yearlyRecords.reduce((a, r) => a + r.housingSale, 0), 0);
  const off = mk({ enabled: false, age: 65 });
  assert.strictEqual(off.yearlyRecords.reduce((a, r) => a + r.housingSale, 0), 0);
});

test("주택 활용 비교: 5개 방법, 거주주택이 꺼져 있으면 null, 입력은 보존", async () => {
  const st = sb.SimulatorCases.get("retire55-base").build(E);
  const before = JSON.stringify(st);
  const r = await A.compareHousing(E, st, {});
  assert.strictEqual(JSON.stringify(st), before);
  assert.strictEqual(r.rows.map((x) => x.key).join(), "keep,rm65,rm70,down,rent");
  const off = JSON.parse(JSON.stringify(st)); off.assets.housing.enabled = false;
  assert.strictEqual(await A.compareHousing(E, off, {}), null);
  const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
  assert.strictEqual(by.keep.safeDelta, 0);
  assert.ok(by.rm65.finalNetWorth < by.keep.finalNetWorth + 1e-9 || by.rm65.safeMonthly > by.keep.safeMonthly); // 주택연금은 순자산을 줄이거나 생활비를 늘린다
  assert.ok(by.down.finalFinancial >= by.keep.finalFinancial);          // 다운사이징 대금이 금융자산으로 들어옴
  assert.ok(r.bestSafe && r.bestWealth);
});

test("월세 전환 비교: 월세 이벤트와 보증금 반환이 들어간다", async () => {
  const st = sb.SimulatorCases.get("retire55-base").build(E);
  const r = await A.compareHousing(E, st, { saleAge: 70, rentMonthly: 1.0, depositRatio: 10 });
  const rent = r.rows.find((x) => x.key === "rent");
  assert.ok(rent.note.includes("월세 100만원") && rent.note.includes("보증금 10%"));
  assert.ok(rent.finalFinancial > 0);
});

test("화면 연결", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "docs", "simulation.html"), "utf8");
  assert.ok(html.includes('id="housingPanel"') && html.includes('id="hsRun"') && html.includes('id="hsBody"'));
  const app = fs.readFileSync(path.join(__dirname, "..", "docs", "app.js"), "utf8");
  assert.ok(app.includes("runHousingUi") && app.includes("markHousingStale"));
});
