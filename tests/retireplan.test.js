// 정년 준비 일정(retireplan.js): 출생연도별 국민연금 나이, 실업급여 12개월, 기초연금 신청 달, 소득 공백
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", "retireplan.js"), "utf8"), sb);
const RP = sb.SimulatorRetirePlan;
const TODAY = new Date(2026, 11, 4, 9);
const item = (r, k) => r.items.find((x) => x.key === k);

test("출생연도별 국민연금 받는 나이(공단 기준)", () => {
  const a = (y) => { const r = RP.npAges(y); return r.normal + "/" + r.early; };
  assert.strictEqual(a(1962), "63/58");
  assert.strictEqual(a(1966), "64/59");
  assert.strictEqual(a(1969), "65/60");
  assert.strictEqual(a(1975), "65/60");
});

test("1971년 5월생, 60세 정년(2031-05-31): 공백 5년, 실업급여 기한, 기초연금 신청 달", () => {
  assert.strictEqual(RP.defaultRetireDate("1971-05"), "2031-05-31"); // 만 60세가 되는 달의 말일
  const r = RP.plan({ birthYM: "1971-05", retireDate: "2031-05-31", pensionType: "db", spouseWorking: true }, TODAY);
  assert.ok(r.ok);
  assert.strictEqual(r.summary.npStartAge, 65);
  assert.strictEqual(r.summary.npStartDate, "2036-05-01");
  assert.strictEqual(r.summary.gapText, "5년");
  assert.strictEqual(item(r, "ub").dateStr, "2031-06-01");
  assert.strictEqual(item(r, "ub").deadlineStr, "2032-05-31"); // 이직일 다음 날부터 12개월
  assert.strictEqual(item(r, "bp").dateStr, "2036-04-01");    // 65세 생일 달(5월)의 한 달 전
  assert.strictEqual(item(r, "bp").deadlineStr, "2036-05-31"); // 생일 달 안에 신청하면 그 달부터
  assert.strictEqual(item(r, "np-check").dateStr, "2026-12-04"); // 지금 바로
  assert.match(item(r, "nhis-plan").body, /피부양자/);
  assert.match(item(r, "sev").title, /DB형/);
  const dates = r.items.map((x) => x.dateStr);
  assert.deepStrictEqual([...dates].sort().join(), dates.join(), "날짜순 정렬");
});

test("이미 퇴직한 경우: 퇴직 전 할 일은 빼고, 지난 실업급여 기한은 놓침으로 표시", () => {
  const r = RP.plan({ birthYM: "1965-03", retireDate: "2025-03-31", pensionType: "dc" }, TODAY);
  assert.ok(!item(r, "sev"));
  assert.strictEqual(item(r, "ub").status, "missed");
  assert.strictEqual(r.summary.npStartAge, 64);
});

test("입력 오류와 달력 파일", () => {
  assert.strictEqual(RP.plan({ birthYM: "", retireDate: "2031-01-01" }, TODAY).ok, false);
  const r = RP.plan({ birthYM: "1972-11", retireDate: RP.defaultRetireDate("1972-11") }, TODAY);
  const ics = RP.toICS(r);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, r.items.length);
  assert.match(ics, /DTSTART;VALUE=DATE:\d{8}/);
});
