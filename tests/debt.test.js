const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "share", "debt", "cases"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const E = sb.SimulatorEngine, D = sb.SimulatorDebt;
const close = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

test("원리금균등: 손계산 월 상환액 (1.5억·연 4.5%·10년)", () => {
  const r = 0.045 / 12, n = 120;
  const pm = 150 * r / (1 - Math.pow(1 + r, -n));
  const p = D.loanPlan({ balance: 150, ratePct: 4.5, years: 10 });
  close(p.monthlyFirst, pm);
  close(p.yearlyFirst, pm * 12);
  close(p.totalPaid, pm * 120, 1e-4);
  close(p.totalInterest, pm * 120 - 150, 1e-4);
  close(p.yearly[9].balanceEnd, 0, 1e-6);
});

test("금리 0%: 원금을 기간으로 나눈다", () => {
  const p = D.loanPlan({ balance: 120, ratePct: 0, years: 10 });
  close(p.yearlyFirst, 12);
  close(p.totalInterest, 0);
});

test("원금균등은 첫해가 더 크고 총 이자가 더 적다", () => {
  const a = D.loanPlan({ balance: 150, ratePct: 4.5, years: 10, method: "annuity" });
  const b = D.loanPlan({ balance: 150, ratePct: 4.5, years: 10, method: "principal" });
  assert.ok(b.yearlyFirst > a.yearlyFirst);
  assert.ok(b.totalInterest < a.totalInterest);
  close(b.yearly[9].balanceEnd, 0, 1e-6);
});

test("이상한 입력도 깨지지 않는다", () => {
  const p = D.loanPlan({ balance: "x", ratePct: -5, years: 0 });
  assert.ok(isFinite(p.yearlyFirst) && p.years >= 1);
});

test("이벤트 반복: years만큼 매년 적용되고 fixed면 물가 연동이 없다", () => {
  const mk = (ev) => {
    const st = E.createDefaultState();
    st.meta.currentAge = 55; st.meta.endAge = 70; st.meta.inflationRate = 5;
    Object.keys(st.assets).forEach((k) => { st.assets[k].enabled = false; });
    Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 1000, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0 });
    st.target.enabled = false;
    st.events = [ev];
    return E.runSimulation(st);
  };
  const sim = mk({ label: "대출", kind: "out", amount: 10, age: 57, years: 3, fixed: true });
  const out = (a) => sim.yearlyRecords.find((r) => r.age === a).eventOut;
  assert.strictEqual(out(56), 0);
  close(out(57), 10); close(out(58), 10); close(out(59), 10);
  assert.strictEqual(out(60), 0);
  const infl = mk({ label: "교육", kind: "out", amount: 10, age: 57, years: 3 });
  const o2 = (a) => infl.yearlyRecords.find((r) => r.age === a).eventOut;
  assert.ok(o2(59) > o2(57) && o2(57) > 10);
  const once = mk({ label: "일시", kind: "out", amount: 10, age: 57 });
  assert.strictEqual(once.yearlyRecords.find((r) => r.age === 58).eventOut, 0);
});

test("공유 링크: 이벤트의 years·fixed를 보존하고 범위를 제한한다", () => {
  const S = Object.values(sb).find((v) => v && v._test && v._test.sanitize);
  const out = S._test.sanitize({ events: [{ label: "x", age: 60, amount: 5, kind: "out", years: 999, fixed: true }, { label: "y", age: 61, amount: 5, years: "abc", fixed: "yes" }] });
  assert.strictEqual(out.events[0].years, 60); assert.strictEqual(out.events[0].fixed, true);
  assert.ok(!("years" in out.events[1]) && !("fixed" in out.events[1])); // 기본값은 생략
});

test("대출 상환 사례: 같은 조건의 무소득 사례보다 일찍 목표 미달이 시작된다", () => {
  const C = sb.SimulatorCases;
  const run = (id) => E.runSimulation(C.get(id).build(E));
  const base = run("retire55-base"), loan = run("retire55-loan");
  assert.ok(loan.summary.firstShortfallAge < base.summary.firstShortfallAge);
  const ev = C.get("retire55-loan").build(E).events.find((x) => x.label.includes("대출"));
  assert.deepStrictEqual([ev.age, ev.years, ev.fixed], [55, 10, true]);
  close(ev.amount, Math.round(D.loanPlan({ balance: 150, ratePct: 4.5, years: 10 }).yearlyFirst * 10) / 10, 1e-9);
});
