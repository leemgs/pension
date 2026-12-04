// 기준값(보험료율 등) 만료 점검: 해가 바뀌었는데 갱신하지 않으면 CI가 알려 줍니다.
// - error(올해 값 없음, 12개월 넘게 미대조) → 테스트 실패
// - warn(기본 연도가 지난해, 일부 미확정, 6개월 경과) → GitHub Actions 경고 주석(::warning::)만 남김
// 월 1회 예약 실행(.github/workflows/test.yml의 schedule)으로 코드 변경이 없어도 점검됩니다.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", "taxrates.js"), "utf8"), sb);
const TR = sb.SimulatorTaxRates;
const at = (s) => new Date(s + "T12:00:00");

test("점검 규칙: 날짜별 결과", () => {
  assert.strictEqual(TR.staleness(at(TR.checked)).level, "ok");            // 대조 당일
  const jan = TR.staleness(at(`${TR.latest + 1}-01-15`));                    // 해가 바뀜, 다음 해 값은 있음
  assert.strictEqual(jan.level, TR.years[TR.latest + 1] ? "warn" : "error");
  const far = TR.staleness(at(`${TR.latest + 5}-03-01`));                    // 표에 없는 해
  assert.strictEqual(far.level, "error");
  assert.ok(far.messages.some((m) => m.includes("아직 없습니다")));
});

test("대조 날짜(checked)는 실제 날짜이고 미래가 아니다", () => {
  assert.match(TR.checked, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!isNaN(at(TR.checked)));
  assert.ok(at(TR.checked) <= new Date(Date.now() + 86400e3), "checked가 미래 날짜입니다");
});

test("오늘 기준 점검(error면 실패, warn이면 경고만)", () => {
  const st = TR.staleness(new Date());
  for (const m of st.messages) console.log(`::${st.level === "error" ? "error" : "warning"} title=기준값 점검::${m}`);
  assert.notStrictEqual(st.level, "error", "기준값 갱신이 필요합니다: " + st.messages.join(" / ") + " → docs/taxrates.js를 고치고 checked 날짜를 바꾸세요.");
});
