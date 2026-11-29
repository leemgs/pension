const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", "bridge.js"), "utf8"), sb);
const calc = (o) => sb.SimulatorBridge.calcBridge(o);
const base = { retireAge: 51, endAge: 95, monthlyLiving: 300, liquid: 30000, liquidReturn: 0, inflation: 0, accountMonthly: 150, npMonthly: 130 };

test("수익률 0%: 55세 전 부족액은 생활비 × 12 × 공백 연수", () => {
  const r = calc(base);
  assert.strictEqual(r.gapYears, 4);
  assert.strictEqual(r.gapSum, 300 * 12 * 4);
  assert.strictEqual(r.balanceAt55, 30000 - 14400);
  assert.ok(r.bridgeOk);
});

test("연금계좌는 55세에 시작, 국민연금은 65세에 시작한다", () => {
  const r = calc(base);
  assert.strictEqual(r.rows.find((x) => x.age === 54).account, 0);
  assert.strictEqual(r.rows.find((x) => x.age === 55).account, 1800);
  assert.strictEqual(r.rows.find((x) => x.age === 64).np, 0);
  assert.strictEqual(r.rows.find((x) => x.age === 65).np, 1560);
});

test("일반 자산이 모자라면 55세 전 소진을 표시한다", () => {
  const r = calc({ ...base, liquid: 7000 });
  assert.ok(!r.bridgeOk);
  assert.strictEqual(r.firstShortBefore55, 52); // 7000 - 3600 = 3400(51세), 3400 - 3600 < 0 → 52세에 모자람
});

test("재취업 소득은 부족액과 필요 자산을 줄인다", () => {
  const a = calc(base), b = calc({ ...base, workMonthly: 250, workYears: 5, workStartAge: 52 });
  assert.ok(b.gapPV < a.gapPV);
  assert.ok(b.balanceAt55 > a.balanceAt55);
});

test("실질수익률이 양수면 필요 자산(현재가치)이 부족액 합보다 작다", () => {
  const r = calc({ ...base, liquidReturn: 5, inflation: 2 });
  assert.ok(r.gapPV < r.gapSum);
});

test("55세 이상 퇴직은 공백이 없다", () => {
  const r = calc({ ...base, retireAge: 56 });
  assert.strictEqual(r.gapYears, 0);
  assert.strictEqual(r.gapSum, 0);
});

test("이상한 입력도 계산이 깨지지 않는다", () => {
  const r = calc({ retireAge: "abc", monthlyLiving: -5, liquid: null });
  assert.ok(Array.isArray(r.rows) && r.rows.length > 0);
});
