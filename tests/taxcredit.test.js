// 연말정산 세액공제 계산기(docs/taxcredit.js) 검증 — 금액 단위 만원
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", "taxcredit.js"), "utf-8"), sb);
const calc = sb.SimulatorTaxCredit.calcPensionCredit;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ""} 기대 ${b}, 실제 ${a}`);

test("가이드 사례: 총급여 5,500만원 초과, 연금저축 600 + IRP 300 → 118.8만원", () => {
  const r = calc({ salary: 6000, ps: 600, irp: 300 });
  near(r.rate, 0.132); near(r.eligible, 900); near(r.psEligible, 600); near(r.irpEligible, 300);
  near(r.baseCredit, 118.8); near(r.applied, 118.8);
  // 누적(가이드 표): 5년 594, 10년 1,188, 20년 2,376, 30년 3,564
  const cum = Object.fromEntries(r.cumulative.map((c) => [c.years, c.amount]));
  near(cum[5], 594); near(cum[10], 1188); near(cum[20], 2376); near(cum[30], 3564);
});

test("총급여 5,500만원 이하는 16.5% (경계 포함), 900만원 납입 시 최대 148.5만원", () => {
  near(calc({ salary: 5500, ps: 600, irp: 300 }).rate, 0.165);
  near(calc({ salary: 5500.1, ps: 600, irp: 300 }).rate, 0.132);
  near(calc({ salary: 5000, ps: 600, irp: 300 }).applied, 148.5);
  // 종합소득자는 4,500만원이 경계
  near(calc({ salary: 4500, incomeType: "comprehensive", ps: 600, irp: 300 }).rate, 0.165);
  near(calc({ salary: 4600, incomeType: "comprehensive", ps: 600, irp: 300 }).rate, 0.132);
});

test("한도: 연금저축 600, 합산 900. 초과 납입은 공제 대상이 아니다", () => {
  const a = calc({ salary: 6000, ps: 1000, irp: 500 }); // 연금저축 600 + IRP 300만 인정
  near(a.psEligible, 600); near(a.irpEligible, 300); near(a.eligible, 900);
  assert.ok(a.notices.some((x) => x.text.includes("600만원까지만")));
  const b = calc({ salary: 6000, ps: 0, irp: 1000 }); // IRP만: 900까지
  near(b.irpEligible, 900); near(b.eligible, 900);
  const c = calc({ salary: 6000, ps: 200, irp: 200 });
  near(c.eligible, 400); near(c.roomToCap, 500); near(c.extraCreditIfFilled, 500 * 0.132);
  const d = calc({ salary: 6000, ps: 1000, irp: 900 }); // 합산 납입 1,900 > 1,800
  assert.ok(d.notices.some((x) => x.level === "warn" && x.text.includes("1,800만원")));
});

test("ISA 만기 이전: 이전액의 10%, 최대 300만원 (한도 합산 900과 별도)", () => {
  near(calc({ salary: 6000, ps: 0, irp: 0, isaTransfer: 2000 }).isaCredit, 200);
  near(calc({ salary: 6000, ps: 0, irp: 0, isaTransfer: 6000 }).isaCredit, 300);
  near(calc({ salary: 6000, ps: 600, irp: 300, isaTransfer: 6000 }).total, 118.8 + 300);
});

test("예상 산출세액이 있으면 공제가 그 한도를 넘지 못하고 경고한다(환급 없음)", () => {
  const r = calc({ salary: 6000, ps: 600, irp: 300, taxLiability: 80 });
  near(r.total, 118.8); near(r.applied, 80); near(r.wasted, 38.8);
  assert.ok(r.notices.some((x) => x.level === "warn" && x.text.includes("산출세액")));
  near(calc({ salary: 6000, ps: 600, irp: 300, taxLiability: "" }).applied, 118.8, "빈 값은 한도 없음");
  near(calc({ salary: 6000, ps: 600, irp: 300, taxLiability: null }).applied, 118.8);
});

test("잘못된 입력(음수·빈 값·문자)은 0으로 처리한다", () => {
  const r = calc({ salary: "", ps: -5, irp: "abc" });
  near(r.eligible, 0); near(r.applied, 0); assert.ok(Number.isFinite(r.effectiveRate));
});
