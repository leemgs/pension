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

test("55세 퇴직: 55세에 시작하고, 국민연금 시작(65세) 전에 일반 투자자산이 먼저 소진되며 연금계좌는 남는다", () => {
  const sim = run("retire55-base");
  assert.strictEqual(sim.yearlyRecords[0].age, 55);
  const r65 = sim.yearlyRecords.find((x) => x.age === 65);
  assert.ok(r65.balances.stock < 0.5, "65세 시점 일반 투자자산이 남아 있음");
  assert.ok(r65.balances.irp + r65.balances.ps + r65.balances.dc > 0, "65세 시점 연금계좌 잔액이 없음");
});

test("55세 퇴직: 56~60세 재취업 소득이 있으면 금융자산 소진이 늦어진다", () => {
  const a = run("retire55-base"), b = run("retire55-work");
  assert.ok(b.summary.shortfallYears < a.summary.shortfallYears);
  assert.ok(b.summary.firstShortfallAge > a.summary.firstShortfallAge);
});

test("55세 퇴직 사례가 주제 묶음에 있고 비교 링크가 맞다", () => {
  const t = sb.SimulatorCases.groups().find((x) => x.topic.id === "retire55");
  assert.strictEqual(t.groups[0].compare, "retire55-base,retire55-work,retire55-phased,retire55-loan,retire55-couple,retire55-ui");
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

test("단계별 재취업 사례: 쉬는 해(59세)에는 근로소득이 없고 60~62세에는 월 150만원 구간이다", () => {
  const sim = run("retire55-phased");
  const at = (a) => sim.yearlyRecords.find((r) => r.age === a);
  assert.ok(at(57).salaryNet > 0);
  assert.strictEqual(at(59).salaryNet, 0);
  assert.ok(at(61).salaryNet > 0 && at(61).salaryNet < at(57).salaryNet);
  assert.strictEqual(at(63).salaryNet, 0);
});

test("부부 합산 사례: 배우자 근로 5년 동안 본인이 피부양자이고 배우자 국민연금은 본인 67세부터", () => {
  const sim = run("retire55-couple");
  const at = (a) => sim.yearlyRecords.find((r) => r.age === a);
  assert.strictEqual(at(57).spouse.primaryDependent, true);
  assert.strictEqual(at(60).spouse.primaryDependent, false);
  assert.strictEqual(at(66).spouse.np, 0);
  assert.ok(at(67).spouse.np > 0.7);
  const base = run("retire55-base");
  assert.ok(sim.summary.shortfallYears < base.summary.shortfallYears);
});
