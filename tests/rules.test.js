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

test("월 최저 보험료 불일치가 표에 공개되어 있다", () => {
  const nh = sb.SimulatorNhis;
  assert.strictEqual(nh.LOW, 2.016); // 20,160원
  const r = byId("nhis-min");
  assert.ok(r.value.includes("19,780") && r.value.includes("20,160"));
});

test("rules.html이 스크립트와 컨테이너를 가진다", () => {
  const html = fs.readFileSync(path.join(docs, "rules.html"), "utf8");
  assert.ok(html.includes('id="rulesBody"') && html.includes('src="rules.js"'));
  assert.ok(fs.readFileSync(path.join(docs, "nav.js"), "utf8").includes('href: "rules.html"'));
});
