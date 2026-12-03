const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(docs, "npextend.js"), "utf8"), sb);
const N = sb.SimulatorNpExtend;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);
const base = { currentYears: 25, currentMonthlyPension: 1.3, extraYears: 5, monthlyIncome: 3, startAge: 65 };

test("손계산: 월 300만원 × 9.5% × 5년, 연금 증가 (0.43/40)×(A+X)/2 × 5", () => {
  const r = N.calcExtra(base);
  close(r.monthlyPay, 3 * 0.095);
  close(r.totalPaid, 3 * 0.095 * 12 * 5);
  close(r.perYear, (0.43 / 40) * (3.193511 + 3) / 2);
  close(r.delta, r.perYear * 5);
  close(r.newMonthlyPension, 1.3 + r.delta);
  close(r.breakEvenYears, r.totalPaid / (r.delta * 12));
  close(r.breakEvenAge, 65 + r.breakEvenYears);
});

test("누적 이득: 본전 나이 이후 순이득이 양수", () => {
  const r = N.calcExtra(base);
  const by = Object.fromEntries(r.ages.map((a) => [a.age, a]));
  assert.ok(r.breakEvenAge < 75 && by[75].net > 0 && by[90].net > by[75].net);
  const rich = N.calcExtra({ ...base, extraYears: 10, monthlyIncome: 6.5 });
  assert.ok(rich.breakEvenAge > r.breakEvenAge - 1e-9 || rich.totalPaid > r.totalPaid);
});

test("기준소득월액 하한·상한", () => {
  assert.strictEqual(N.calcExtra({ ...base, monthlyIncome: 0.1 }).income, 0.4);
  assert.strictEqual(N.calcExtra({ ...base, monthlyIncome: 99 }).income, 6.59);
  assert.ok(N.calcExtra({ ...base, monthlyIncome: 0.1 }).incomeClamped);
});

test("가입기간 10년 미만이면 표시한다", () => {
  assert.ok(N.calcExtra({ ...base, currentYears: 3, extraYears: 5 }).belowMin);
  assert.ok(!N.calcExtra({ ...base, currentYears: 5, extraYears: 5 }).belowMin);
});

test("추가 납부 0년·이상한 입력", () => {
  const z = N.calcExtra({ ...base, extraYears: 0 });
  assert.strictEqual(z.totalPaid, 0); assert.strictEqual(z.breakEvenYears, null);
  const w = N.calcExtra({ currentYears: "x", extraYears: -3, monthlyIncome: "abc", startAge: 99 });
  assert.ok(isFinite(w.totalPaid) && w.startAge === 70);
});

test("페이지·메뉴·기준 표 연결", () => {
  const html = fs.readFileSync(path.join(docs, "np-extend.html"), "utf8");
  assert.ok(html.includes('id="neForm"') && html.includes('src="npextend.js"'));
  assert.ok(fs.readFileSync(path.join(docs, "nav.js"), "utf8").includes('href: "np-extend.html"'));
  assert.ok(fs.readFileSync(path.join(docs, "rules.js"), "utf8").includes("np-extend"));
});
