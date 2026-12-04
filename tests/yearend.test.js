// 연말 점검(yearend.js): 남은 세액공제 한도, ISA 이전 기한, 금융소득·사적연금 기준, 내년 변경 기준
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "taxcredit", "fincome", "yearend"]) vm.runInContext(fs.readFileSync(path.join(docs, f + ".js"), "utf8"), sb);
const YE = sb.SimulatorYearEnd;
const DEC4 = new Date(2026, 11, 4, 9);
const base = { incomeType: "salary", salary: 6000, ps: 300, irp: 0 };
const card = (r, id) => r.cards.find((c) => c.id === id);

test("남은 날과 12월 마지막 평일", () => {
  const r = YE.plan(base, DEC4);
  assert.strictEqual(r.daysLeft, 27);
  assert.strictEqual(r.lastBizDay, "2026-12-31"); // 목요일
  assert.strictEqual(YE.plan(base, new Date(2027, 11, 30, 9)).lastBizDay, "2027-12-31"); // 금요일
  assert.strictEqual(YE.plan(base, new Date(2028, 11, 1, 9)).lastBizDay, "2028-12-29"); // 31일이 일요일
});

test("세액공제: 남은 한도와 추가 환급액(연금저축부터 채움)", () => {
  const c = card(YE.plan(base, DEC4), "credit");
  assert.strictEqual(c.status, "todo");
  assert.match(c.headline, /600만원을 더 넣으면 약 79\.2만원/); // 13.2% × 600
  assert.match(c.actions[0], /연금저축 300만원 \+ IRP 300만원/);
  const low = card(YE.plan({ ...base, salary: 5500 }, DEC4), "credit");
  assert.match(low.headline, /약 99만원/); // 16.5% 구간(5,500만원 이하)
  const full = card(YE.plan({ ...base, ps: 600, irp: 300 }, DEC4), "credit");
  assert.strictEqual(full.status, "ok");
  const none = card(YE.plan({ ...base, salary: 0 }, DEC4), "credit");
  assert.strictEqual(none.status, "info");
});

test("ISA: 60일 기한, 해를 넘기는 기한 안내, 추가 공제 최대 300만원", () => {
  const r = YE.plan({ ...base, isaMaturity: "2026-11-20", isaAmount: 5000 }, DEC4);
  const c = card(r, "isa");
  assert.strictEqual(c.status, "todo");
  assert.ok(c.detail.some((d) => d.includes("2027-01-19"))); // 11/20 + 60일
  assert.ok(c.detail.some((d) => d.includes("1월 이후면 내년 공제")));
  assert.ok(c.detail.some((d) => d.includes("추가 세액공제 300만원")));
  assert.ok(r.checklist.some((x) => x.date === "2027-01-19"));
  const late = card(YE.plan({ ...base, isaMaturity: "2026-09-01", isaAmount: 2000 }, DEC4), "isa");
  assert.strictEqual(late.status, "warn");
  const done = card(YE.plan({ ...base, isaMaturity: "2026-11-20", isaTransfer: 2000 }, DEC4), "isa");
  assert.strictEqual(done.status, "ok");
  assert.ok(done.detail.some((d) => d.includes("추가 세액공제 200만원")));
  assert.strictEqual(card(YE.plan(base, DEC4), "isa"), undefined); // 입력 없으면 카드 없음
});

test("금융소득·사적연금 기준", () => {
  const near = card(YE.plan({ ...base, interest: 1500, dividend: 300, finExpected: 100 }, DEC4), "fin");
  assert.strictEqual(near.status, "todo"); // 1,900만원 → 여유 100만원
  assert.match(near.headline, /100만원 남았습니다/);
  const over = card(YE.plan({ ...base, interest: 2100 }, DEC4), "fin");
  assert.strictEqual(over.status, "warn");
  assert.strictEqual(card(YE.plan({ ...base, privatePension: 1400 }, DEC4), "private").status, "todo");
  assert.strictEqual(card(YE.plan({ ...base, privatePension: 1600 }, DEC4), "private").status, "warn");
  assert.strictEqual(card(YE.plan({ ...base, privatePension: 800 }, DEC4), "private").status, "ok");
});

test("내년부터 달라지는 기준(연도별 표에서 가져옴)", () => {
  const c = card(YE.plan(base, DEC4), "next");
  assert.ok(c, "2027년 변경 카드");
  assert.ok(c.detail.some((d) => d.includes("13.14% → 13.9%")));
  assert.ok(c.detail.some((d) => d.includes("4.75% → 5%")));
  assert.ok(c.detail.some((d) => d.includes("66,048원 → 68,480원")));
});
