const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "nhis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf8"), sb);
const N = sb.SimulatorNhis;
const close = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);
const base = { retireMonth: 3, monthlySalary: 500, houseMarket: 85000 };

test("임의계속 보험료 = 평균 보수 × 7.19% × 부담 비율 × (1+장기요양 13.14%)", () => {
  const r = N.calcNhis(base);
  close(r.optMonthly50, 500 * 0.0719 * 0.5 * 1.1314);
  close(r.optMonthly100, 500 * 0.0719 * 1.1314);
  close(r.total.opt50, r.optMonthly50 * 36);
});

test("재산 보험료: 8.5억 주택(공시 69%) 점수 637점 × 211.5원", () => {
  const r = N.calcNhis(base);
  close(r.propertyMonthly, 637 * 211.5 / 10000, 0.01);
});

test("소득은 11월에 갱신: 퇴직 첫 달은 전년도 소득, 퇴직 3월이면 11월부터 3개월치 소득", () => {
  const r = N.calcNhis(base);
  assert.strictEqual(r.rows[0].calMonth, 4);
  close(r.rows[0].assessedIncome, 3000);        // 500 × 12 × 50%
  const nov = r.rows.find((x) => x.calMonth === 11);
  close(nov.assessedIncome, 750);                // 500 × 3개월 × 50%
  const later = r.rows.find((x) => x.calMonth === 11 && x.incomeYear === 1);
  close(later.assessedIncome, 0);
});

test("재산·소득이 거의 없으면 지역가입자가 더 싸다", () => {
  const r = N.calcNhis({ retireMonth: 3, monthlySalary: 500 });
  assert.strictEqual(r.verdict, "local");
  assert.ok(r.total.local < r.total.opt50);
});

test("재산이 크면 임의계속이 유리하다(본인 부담 100% 가정도 이긴다)", () => {
  const r = N.calcNhis({ retireMonth: 3, monthlySalary: 300, houseMarket: 200000 });
  assert.strictEqual(r.verdict, "both");
});

test("금융소득 1,000만원 초과 시 전액 반영, 이하면 반영 안 함", () => {
  const a = N.calcNhis({ ...base, fin: 1000 }), b = N.calcNhis({ ...base, fin: 1100 });
  const last = (r) => r.rows[r.rows.length - 1].assessedIncome;
  close(last(a), 0);
  close(last(b), 1100);
});

test("피부양자 판정: 소득 2,000만원·재산 5.4억원 경계", () => {
  assert.ok(N.dependentCheck({ income: 2000, propertyBase: 54000 }).ok);
  assert.ok(!N.dependentCheck({ income: 2100, propertyBase: 0 }).ok);
  assert.ok(!N.dependentCheck({ income: 1500, propertyBase: 60000 }).ok);
  assert.ok(N.dependentCheck({ income: 900, propertyBase: 60000 }).ok);
  assert.ok(!N.dependentCheck({ income: 0, propertyBase: 100000 }).ok);
  assert.ok(!N.dependentCheck({ income: 500, propertyBase: 0, business: 500 }).ok);
});

test("이상한 입력도 계산이 깨지지 않는다", () => {
  const r = N.calcNhis({ retireMonth: "x", monthlySalary: -3, houseMarket: null });
  assert.strictEqual(r.rows.length, 37);
  assert.ok(isFinite(r.total.local));
});
