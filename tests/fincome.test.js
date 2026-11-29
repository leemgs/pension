// 금융소득 2,000만원 관리 도구(docs/fincome.js) 검증 — 금액 단위 만원, 손계산과 비교
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", "fincome.js"), "utf-8"), sb);
const { calcFinancialIncome: calc, financialTax, progressive } = sb.SimulatorFinIncome;
const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${msg || ""} 기대 ${b}, 실제 ${a}`);

test("기본세율 누진공제 방식 산출세액(만원)", () => {
  near(progressive(1400), 84); near(progressive(3000), 324); near(progressive(4000), 474);
  near(progressive(6000), 864); near(progressive(15000), 3706); near(progressive(0), 0);
});

test("2,000만원 이하는 15.4% 분리과세로 끝난다", () => {
  const r = calc({ interest: 500, dividend: 1000, otherBase: 3000 });
  near(r.total, 1500); near(r.tax, 1500 * 0.154); assert.strictEqual(r.comprehensive, false);
  near(r.extraTax, 0, "추가 부담 없음"); assert.strictEqual(r.over, 0); near(r.room, 500);
  near(calc({ interest: 0, dividend: 2000, otherBase: 3000 }).tax, 308, "경계(2,000만원)는 분리과세");
});

test("손계산: 금융소득 3,000만원 + 다른 과세표준 3,000만원", () => {
  // ① Tax(3000+3000)=864, ② 2000×14% + Tax(3000+1000)=280+474=754 → 큰 값 864, 금융소득분 = 864 − Tax(3000)=324 → 540, 지방세 포함 594
  const r = calc({ interest: 1000, dividend: 2000, otherBase: 3000 });
  near(r.tax, 594); assert.strictEqual(r.comprehensive, true); assert.ok(r.method.includes("전액 합산"));
  near(r.over, 1000); near(r.sepOnlyTax, 3000 * 0.154);
  near(r.extraTax, 594 - 462, "분리과세(462) 대비 추가 132");
  // 초과분 1,000만원의 한계 세액: (594 − 308) / 1000
  near(r.marginalOnExcess, (594 - 308) / 1000);
});

test("비교과세: 다른 소득이 없으면 ②(14% 보장)가 적용된다", () => {
  // base 0, F 2,100: ① Tax(2100)=189, ② 280 + Tax(100)=286 → 286, 지방세 포함 314.6
  const t = financialTax(2100, 0);
  near(t.national, 286); near(t.total, 286 * 1.1); assert.ok(t.method.includes("비교과세"));
});

test("금융소득이 커질수록 세금은 늘어난다 (감소 구간 없음)", () => {
  for (const base of [0, 3000, 6000, 20000]) {
    let prev = 0;
    for (const f of [1000, 1900, 2000, 2001, 2500, 3000, 5000, 10000]) {
      const t = financialTax(f, base).total;
      assert.ok(t >= prev - 1e-9, `기준 ${base}, ${f}에서 감소`); prev = t;
    }
  }
});

test("절벽 효과: 기준선을 1만원 넘으면 금융소득 전체가 합산 계산되어 세금이 한 번에 늘어난다", () => {
  // 손계산: 다른 과세표준 3,000 → ① Tax(5001)=624.24, 3000일 때 324 → 300.24×1.1=330.264, 경계 308 → +22.264
  near(calc({ interest: 0, dividend: 2500, otherBase: 3000 }).cliff, 330.264 - 308, "base 3000", 0.01);
  // 다른 과세표준 6,000 → ① Tax(8001)=1344.24, Tax(6000)=864 → 480.24×1.1=528.264, 경계 308 → +220.264
  near(calc({ interest: 0, dividend: 2500, otherBase: 6000 }).cliff, 528.264 - 308, "base 6000", 0.01);
  assert.ok(calc({ interest: 0, dividend: 2500, otherBase: 6000 }).notices.some((x) => x.text.includes("한 번에 약 220만원")));
  // 다른 소득이 없으면 ②(14% 보장)라 절벽 없음
  assert.ok(calc({ interest: 0, dividend: 2500, otherBase: 0 }).cliff < 5);
});

test("기준선 근접/초과/건보 1,000만원 안내", () => {
  const near90 = calc({ interest: 0, dividend: 1900, otherBase: 3000 });
  assert.ok(near90.notices.some((x) => x.level === "info" && x.text.includes("근접")));
  const over = calc({ interest: 0, dividend: 2500, otherBase: 3000 });
  assert.ok(over.notices.some((x) => x.level === "warn" && x.text.includes("종합과세 대상")));
  assert.ok(over.notices.some((x) => x.text.includes("1,000만원을 넘으면")));
  assert.ok(!calc({ interest: 0, dividend: 800, otherBase: 3000 }).notices.length);
});

test("시나리오 표는 9개이고 입력이 이상해도 안전하다", () => {
  assert.strictEqual(calc({ interest: 1, dividend: 1, otherBase: 1 }).scenarios.length, 9);
  const r = calc({ interest: "", dividend: -5, otherBase: "abc" });
  near(r.total, 0); near(r.tax, 0); assert.ok(Number.isFinite(r.effective));
});
