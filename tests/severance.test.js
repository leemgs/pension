const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", "severance.js"), "utf8"), sb);
const S = sb.SimulatorSeverance;
const close = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

test("퇴직소득세 손계산: 3억원·25년 근속", () => {
  const r = S.retirementTax(30000, 25);
  assert.strictEqual(r.tenureDeduction, 5500);
  close(r.converted, 11760);
  close(r.convertedDeduction, 6962);
  close(r.taxBase, 4798);
  close(r.convertedTax, 593.7);
  close(r.tax, 1236.875);
  close(r.total, 1236.875 * 1.1);
});

test("퇴직소득세 손계산: 2억원·20년 근속", () => {
  close(S.retirementTax(20000, 20).tax, 702.5);
});

test("근속연수공제·환산급여공제 구간 경계", () => {
  assert.strictEqual(S.tenureDeduction(5), 500);
  assert.strictEqual(S.tenureDeduction(10), 1500);
  assert.strictEqual(S.tenureDeduction(20), 4000);
  close(S.convertedDeduction(800), 800);
  close(S.convertedDeduction(7000), 4520);
  close(S.convertedDeduction(10000), 6170);
  close(S.convertedDeduction(30000), 15170);
});

test("1년 미만 근속은 1년으로 올리고 음수·이상값은 0으로 처리한다", () => {
  assert.strictEqual(S.retirementTax(1000, 0.3).years, 1);
  assert.strictEqual(S.retirementTax(-5, 10).tax, 0);
  assert.strictEqual(S.retirementTax("abc", "x").tax, 0);
});

test("연금수령: 수익률 0%·20년 분할 — 1~10년차 70%, 11~20년차 60%", () => {
  const rt = S.retirementTax(30000, 25).total;
  const p = S.pensionPlan({ severance: 30000, years: 25, transferRatio: 100, startAge: 55, payoutYears: 20, returnRate: 0 });
  close(p.retirementTaxInPension, rt * (0.5 * 0.7 + 0.5 * 0.6));
  assert.ok(!p.anyOverLimit);
  close(p.taxSaved, rt - p.retirementTaxInPension);
  close(p.totalPay, 30000);
});

test("수령 기간이 짧으면 한도 초과(연금외수령)로 감면이 줄어든다", () => {
  const rt = S.retirementTax(30000, 25).total;
  const p5 = S.pensionPlan({ severance: 30000, years: 25, transferRatio: 100, startAge: 55, payoutYears: 5, returnRate: 0 });
  assert.ok(p5.anyOverLimit);
  assert.ok(p5.retirementTaxInPension > rt * 0.7);
  assert.ok(p5.retirementTaxInPension <= rt + 0.001);
  const p10 = S.pensionPlan({ severance: 30000, years: 25, transferRatio: 100, startAge: 55, payoutYears: 10, returnRate: 0 });
  assert.ok(!p10.anyOverLimit);
  close(p10.retirementTaxInPension, rt * 0.7);
});

test("일부만 이전하면 이전하지 않은 몫의 세금은 지금 낸다", () => {
  const rt = S.retirementTax(30000, 25).total;
  const p = S.pensionPlan({ severance: 30000, years: 25, transferRatio: 60, startAge: 55, payoutYears: 20, returnRate: 0 });
  close(p.paidNowTax, rt * 0.4);
  close(p.deferredTax, rt * 0.6);
});

test("운용수익이 있으면 수익분에 연금소득세가 붙는다", () => {
  const p = S.pensionPlan({ severance: 30000, years: 25, transferRatio: 100, startAge: 55, payoutYears: 20, returnRate: 3 });
  assert.ok(p.growthTax > 0);
  assert.ok(p.totalPay > 30000);
});

test("일시금: 세후 수령액 = 퇴직급여 − 퇴직소득세", () => {
  const l = S.lumpSum({ severance: 30000, years: 25 });
  close(l.net, 30000 - S.retirementTax(30000, 25).total);
});

test("수령 기간별 비교 6개 행", () => {
  const c = S.compareYears({ severance: 30000, years: 25, transferRatio: 100, startAge: 55, returnRate: 3 });
  assert.strictEqual(c.length, 6);
  assert.ok(c[0].overLimit && !c[1].overLimit);
});
