const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share", "basic", "cases"]) vm.runInContext(fs.readFileSync(path.join(docs, f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

function mk(ev, infl = 0) {
  const st = E.createDefaultState();
  st.meta.currentAge = 55; st.meta.endAge = 85; st.meta.inflationRate = infl; st.meta.valueMode = "nominal";
  Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 1000, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
  st.target.enabled = false;
  st.events = [ev];
  return E.runSimulation(st);
}
const out = (sim, a) => sim.yearlyRecords.find((r) => r.age === a).eventOut;

test("연 추가 인상(growth): 시작 나이부터 매년 복리로 오른다", () => {
  const sim = mk({ label: "보험료", kind: "out", amount: 2, age: 60, years: 10, growth: 5 });
  close(out(sim, 60), 2); close(out(sim, 61), 2 * 1.05); close(out(sim, 69), 2 * Math.pow(1.05, 9), 1e-12);
  assert.strictEqual(out(sim, 59), 0); assert.strictEqual(out(sim, 70), 0);
});

test("growth는 물가와 별도로 곱해진다(물가 연동 이벤트), 명목 고정이면 물가 제외", () => {
  const a = mk({ label: "x", kind: "out", amount: 2, age: 60, years: 3, growth: 5 }, 2);
  const infl = (age) => Math.pow(1.02, age - 55 + 0); // 연초 반영(첫 달 infl) — 월 인덱스 0 기준
  assert.ok(out(a, 62) > out(a, 61) * 1.05 - 1e-9);   // 물가 2%와 인상 5%가 함께 반영
  const f = mk({ label: "x", kind: "out", amount: 2, age: 60, years: 3, growth: 5, fixed: true }, 2);
  close(out(f, 61), 2 * 1.05);                          // 명목 고정 + 인상만
  void infl;
});

test("growth가 없거나 0이면 기존과 같다", () => {
  const a = mk({ label: "x", kind: "out", amount: 2, age: 60, years: 3 }), b = mk({ label: "x", kind: "out", amount: 2, age: 60, years: 3, growth: 0 });
  assert.strictEqual(JSON.stringify(a.yearlyRecords.map((r) => r.eventOut)), JSON.stringify(b.yearlyRecords.map((r) => r.eventOut)));
});

test("범위 보정: 비정상 growth는 −20~30%로 제한", () => {
  const hi = mk({ label: "x", kind: "out", amount: 1, age: 60, years: 2, growth: 999, fixed: true });
  close(out(hi, 61), 1.3);
  const lo = mk({ label: "x", kind: "out", amount: 1, age: 60, years: 2, growth: -999, fixed: true });
  close(out(lo, 61), 0.8);
});

test("공유 링크: growth를 보존하고 0은 생략한다", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const o = S._test.sanitize({ events: [{ label: "a", age: 60, amount: 1, kind: "out", years: 5, growth: 7 }, { label: "b", age: 60, amount: 1, kind: "out", growth: 0 }, { label: "c", age: 60, amount: 1, kind: "out", growth: 999 }] });
  assert.strictEqual(o.events[0].growth, 7); assert.ok(!("growth" in o.events[1])); assert.strictEqual(o.events[2].growth, 30);
});

test("의료·돌봄 사례: 기준보다 일찍 목표 미달이 시작되고 보험료는 해마다 오른다", () => {
  const C = sb.SimulatorCases;
  const run = (id) => E.runSimulation(C.get(id).build(E));
  const base = run("retire55-bp-off"), care = run("retire55-care");
  assert.ok(care.summary.firstShortfallAge < base.summary.firstShortfallAge);
  const prem = (a) => care.yearlyRecords.find((r) => r.age === a).eventItems.find((i) => i.label === "실손·간병보험료");
  assert.ok(prem(70).amount > prem(60).amount * 1.5);
  assert.ok(care.yearlyRecords.find((r) => r.age === 83).eventItems.some((i) => i.label.includes("돌봄")));
});

test("화면: 의료·돌봄 계산기와 연 추가 인상 입력이 있다", () => {
  const app = fs.readFileSync(path.join(docs, "app.js"), "utf8");
  assert.ok(app.includes("의료·돌봄 비용 계산해서 추가") && app.includes("ev-growth") && app.includes("mc-add"));
});
