const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(docs, "basic.js"), "utf8"), sb);
const B = sb.SimulatorBasicPension;
const close = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);
const base = { household: "single", earnedMonthly: 0, npMonthly: 130, otherMonthly: 0, realEstate: 20000, financial: 5000, debt: 0, region: "metro" };

test("손계산: 국민연금 130 + 재산 (2억−1.35억+(5천−2천))×4%/12", () => {
  const r = B.judge(base);
  close(r.assetNet, 20000 - 13500 + 3000);
  close(r.assetIncome, 9500 * 0.04 / 12);
  close(r.recognized, 130 + 9500 * 0.04 / 12);
  assert.ok(r.eligible);
  close(r.margin, 247 - r.recognized);
  close(r.monthlyMax, 34.97);
});

test("근로소득: 116만원 공제 후 70% 반영", () => {
  close(B.judge({ ...base, npMonthly: 0, realEstate: 0, financial: 0, earnedMonthly: 316 }).incomeEval, (316 - 116) * 0.7);
  close(B.judge({ ...base, npMonthly: 0, realEstate: 0, financial: 0, earnedMonthly: 100 }).incomeEval, 0);
});

test("선정기준액 경계: 단독 247, 부부 395.2", () => {
  const edge = { ...base, realEstate: 0, financial: 0, npMonthly: 247 };
  assert.ok(B.judge(edge).eligible);
  assert.ok(!B.judge({ ...edge, npMonthly: 247.1 }).eligible);
  const cp = { ...edge, household: "couple", npMonthly: 395.2 };
  assert.ok(B.judge(cp).eligible);
  assert.ok(!B.judge({ ...cp, npMonthly: 395.3 }).eligible);
});

test("부부 동시 수급은 각각 20% 감액, 한 명만 받으면 감액 없음", () => {
  const r = B.judge({ ...base, household: "couple", bothReceive: true });
  close(r.perPerson, 34.97 * 0.8);
  close(B.judge({ ...base, household: "couple", bothReceive: false }).perPerson, 34.97);
});

test("국민연금 월 52.455만원 초과 시 연계감액 가능, 최소 50% 지급", () => {
  assert.ok(!B.judge({ ...base, npMonthly: 52 }).linkRisk);
  const r = B.judge({ ...base, npMonthly: 60, realEstate: 0, financial: 0 });
  assert.ok(r.linkRisk);
  close(r.monthlyMin, 34.97 * 0.5);
  close(r.monthlyMax, 34.97);
});

test("재산이 기본재산액 이하이면 재산 환산액은 0, 부채는 재산을 줄인다", () => {
  close(B.judge({ ...base, realEstate: 10000, financial: 0 }).assetIncome, 0);
  const a = B.judge({ ...base, debt: 0 }), b = B.judge({ ...base, debt: 5000 });
  assert.ok(b.assetIncome < a.assetIncome);
});

test("지역별 기본재산액과 직접 입력값", () => {
  assert.ok(B.judge({ ...base, region: "rural" }).assetIncome > B.judge({ ...base, region: "metro" }).assetIncome);
  close(B.judge({ ...base, baseAsset: 5000 }).baseAsset, 5000);
});

test("이상한 입력도 깨지지 않는다", () => {
  const r = B.judge({ household: "x", earnedMonthly: "abc", realEstate: -5, region: "nope" });
  assert.ok(isFinite(r.recognized) && r.eligible);
});

test("기초연금 페이지·메뉴·기준 표 연결", () => {
  const html = fs.readFileSync(path.join(docs, "basic-pension.html"), "utf8");
  assert.ok(html.includes('id="bpForm"') && html.includes('src="basic.js"'));
  assert.ok(fs.readFileSync(path.join(docs, "nav.js"), "utf8").includes('href: "basic-pension.html"'));
  const rules = fs.readFileSync(path.join(docs, "rules.js"), "utf8");
  assert.ok(rules.includes("bp-limit") && rules.includes("247만원"));
});
