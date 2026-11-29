// 생애 이벤트(일시 수입·지출) 검증
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console, setTimeout };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
const E = sb.SimulatorEngine, A = sb.SimulatorAnalysis;
const clone = (o) => JSON.parse(JSON.stringify(o));
const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg || ""} 기대 ${b}, 실제 ${a}`);

/** 일반 투자 100(수익률 0%)만 있는 단순 상태. 계좌형 연금은 끄고 나이 48~70세. */
function base(over) {
  const st = E.createDefaultState();
  st.meta.currentAge = 48; st.meta.endAge = 70; st.meta.inflationRate = 0; st.meta.valueMode = "nominal";
  st.target.enabled = false; st.target.startAge = 65;
  for (const k of Object.keys(st.assets)) st.assets[k].enabled = false;
  Object.assign(st.assets.stockPortfolio, { enabled: true, currentBalance: 100, currentPrincipalRatio: 100, priceReturnRate: 0, dividendRate: 0, contribEndAge: 0, monthlyContrib: 0, startAge: 65 });
  Object.assign(st, over || {});
  return st;
}
const run = (st) => E.runSimulation(clone(st));
const at = (r, age) => r.yearlyRecords.find((x) => x.age === age);

test("이벤트가 없으면 기존 결과와 같다", () => {
  const a = E.runSimulation(clone(E.createDefaultState()));
  const b = E.createDefaultState(); b.events = [];
  const r = E.runSimulation(clone(b));
  assert.strictEqual(a.summary.finalNetWorth, r.summary.finalNetWorth);
  assert.ok(r.yearlyRecords.every((x) => x.eventIn === 0 && x.eventOut === 0 && x.eventUnfunded === 0));
});

test("지출 이벤트: 일반 투자 잔액에서 빠지고 이후 잔액에 반영된다", () => {
  const st = base({ events: [{ label: "자녀 결혼 지원", age: 55, amount: 30, kind: "out" }] });
  const r = run(st);
  near(at(r, 54).balances.stock, 100); near(at(r, 55).balances.stock, 70); near(at(r, 60).balances.stock, 70);
  near(at(r, 55).eventOut, 30); near(at(r, 55).eventUnfunded, 0);
  assert.strictEqual(at(r, 55).eventItems[0].label, "자녀 결혼 지원");
  near(r.summary.eventUnfundedTotal, 0);
});

test("수입 이벤트: 일반 투자 계좌로 입금된다 (일반 투자가 꺼져 있어도 현금처럼 보유)", () => {
  const st = base({ events: [{ label: "퇴직금 일시금", age: 60, amount: 50, kind: "in" }] });
  near(at(run(st), 60).balances.stock, 150);
  st.assets.stockPortfolio.enabled = false;
  const r = run(st);
  near(at(r, 59).balances.financialTotal, 0, "꺼진 일반 투자는 0에서 시작", 1e-6);
  near(at(r, 60).balances.financialTotal, 50, "입금분은 금융자산에 포함", 1e-6);
});

test("자금이 모자라면 부족액을 기록하고 요약에 반영한다", () => {
  const st = base({ events: [{ label: "큰 지출", age: 52, amount: 130, kind: "out" }] });
  const r = run(st);
  near(at(r, 52).balances.stock, 0); near(at(r, 52).eventOut, 100); near(at(r, 52).eventUnfunded, 30);
  near(r.summary.eventUnfundedTotal, 30); assert.strictEqual(r.summary.firstEventUnfundedAge, 52);
});

test("출처 순서: 일반 투자 → ISA → 연금저축. 연금계좌는 55세 이후에만 쓴다", () => {
  const mk = (age) => {
    const st = base({ events: [{ label: "지출", age, amount: 150, kind: "out" }] });
    Object.assign(st.assets.isa, { enabled: true, currentBalance: 30, currentPrincipalRatio: 100, monthlyContrib: 0, returnRate: 0, dividendRate: 0, maturityYears: 30, termYears: 30 });
    Object.assign(st.assets.pensionSavings, { enabled: true, currentBalance: 100, growthRatio: 0, dividendRatio: 0, growthReturnRate: 0, dividendReturnRate: 0, returnRate: 0, dividendRate: 0, contribEndAge: 0, startAge: 65 });
    return run(st);
  };
  const r56 = mk(56); // 투자 100 + ISA 30 + 연금저축 20 = 150
  near(at(r56, 56).balances.stock, 0); near(at(r56, 56).balances.isa, 0); near(at(r56, 56).balances.ps, 80); near(at(r56, 56).eventUnfunded, 0);
  const r50 = mk(50); // 55세 전에는 연금저축 사용 불가 → 130만 조달, 20 부족
  near(at(r50, 50).balances.ps, 100); near(at(r50, 50).eventUnfunded, 20);
});

test("금액은 현재가치이며 물가만큼 증액된다", () => {
  const st = base({ events: [{ label: "지출", age: 58, amount: 10, kind: "out" }] });
  st.meta.inflationRate = 2;
  const r = run(st);
  near(at(r, 58).eventOut, 10 * Math.pow(1.02, 58 - 48), "명목 금액", 1e-6);
  st.meta.valueMode = "real";
  near(run(st).yearlyRecords.find((x) => x.age === 58).eventOut, 10, "현재가치 표시", 1e-6);
});

test("범위 밖 나이·0 이하 금액·잘못된 항목은 무시한다", () => {
  const st = base({ events: [{ label: "범위 밖", age: 30, amount: 50, kind: "out" }, { label: "0", age: 55, amount: 0, kind: "out" }, { label: "음수", age: 55, amount: -5, kind: "in" }, null, { age: "x" }] });
  const r = run(st);
  assert.ok(r.yearlyRecords.every((x) => x.eventOut === 0 && x.eventIn === 0));
  near(at(r, 60).balances.stock, 100);
});

test("같은 나이의 여러 이벤트는 합산되고, 경고 분석이 부족 연도를 알려 준다", () => {
  const st = base({ events: [{ label: "a", age: 55, amount: 40, kind: "out" }, { label: "b", age: 55, amount: 40, kind: "out" }, { label: "c", age: 55, amount: 40, kind: "out" }] });
  const r = run(st);
  near(at(r, 55).eventOut, 100); near(at(r, 55).eventUnfunded, 20); assert.strictEqual(at(r, 55).eventItems.length, 3);
  const w = A.analyzeWarnings(r, st);
  assert.ok(w.some((x) => x.level === "danger" && x.text.includes("생애 이벤트") && x.text.includes("55세")), JSON.stringify(w.map((x) => x.text)));
});

test("이벤트는 현금흐름(CIF)이 아니라 자산에만 영향을 준다", () => {
  const st = base({ events: [{ label: "지출", age: 55, amount: 30, kind: "out" }] });
  const a = run(base()), b = run(st);
  near(at(a, 55).grossCif, at(b, 55).grossCif, "수익률·배당 0%라 CIF 동일");
  near(at(a, 55).balances.financialTotal - at(b, 55).balances.financialTotal, 30);
});
