const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "cases"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine;
const run = (id) => E.runSimulation(sb.SimulatorCases.get(id).build(E));

test("51세 퇴직: 55세 전에는 연금계좌에서 인출하지 않는다", () => {
  const sim = run("retire51-base");
  assert.strictEqual(sim.yearlyRecords[0].age, 51);
  for (const r of sim.yearlyRecords.filter((x) => x.age < 55)) {
    assert.ok(r.irp === 0 && r.ps === 0 && r.dc === 0, r.age + "세에 연금계좌 인출");
  }
  assert.ok(sim.yearlyRecords.some((r) => r.age >= 55 && (r.irp > 0 || r.ps > 0)));
});

test("51세 퇴직: 재취업 소득이 있으면 금융자산 소진이 늦어진다", () => {
  const a = run("retire51-base"), b = run("retire51-work");
  assert.ok(b.summary.shortfallYears < a.summary.shortfallYears);
  assert.ok(b.summary.firstShortfallAge > a.summary.firstShortfallAge);
});

test("51세 퇴직 사례가 주제 묶음에 있고 비교 링크가 맞다", () => {
  const t = sb.SimulatorCases.groups().find((x) => x.topic.id === "retire51");
  assert.strictEqual(t.groups[0].compare, "retire51-base,retire51-work");
});

test("모든 사례: 화면이 다시 계산하는 수익률(성장/배당 가중평균)과 사례의 수익률이 같다", () => {
  for (const c of sb.SimulatorCases.list) {
    const st = c.build(E);
    for (const k of ["dcPension", "irp", "pensionSavings"]) {
      const a = st.assets[k];
      if (!a.enabled) continue;
      const g = a.growthRatio / 100, d = a.dividendRatio !== undefined ? a.dividendRatio / 100 : 1 - g;
      const ret = g * a.growthReturnRate + d * a.dividendReturnRate;
      assert.ok(Math.abs(ret - (a.returnRate + 0)) < 0.2 || Math.abs(ret - (a.growthReturnRate * g + a.dividendRate * d)) < 0.2, c.id + " " + k + " " + ret + " vs " + a.returnRate);
    }
  }
});
