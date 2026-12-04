const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const read = (f) => fs.readFileSync(path.join(docs, f), "utf8");

test("옵션 패널 4개가 접기/펼치기(details)이고 배지를 가진다", () => {
  const html = read("simulation.html");
  for (const id of ["spouse-panel", "nhis-continue-panel", "basic-pension-panel", "unemployment-panel"]) {
    assert.ok(new RegExp('<details class="panel-box opt-panel" id="' + id + '">').test(html), id);
    assert.ok(html.includes('id="' + id + '-badge"'), id + " 배지");
  }
  for (const c of ["spouseContainer", "nhisContinueContainer", "basicPensionContainer", "unemploymentContainer"]) assert.ok(html.includes('id="' + c + '"'), c);
});

test("플랜 신호등 영역과 갱신 함수가 연결되어 있다", () => {
  assert.ok(read("simulation.html").includes('id="planSignal"'));
  const app = read("app.js");
  assert.ok(app.includes("renderPlanSignal(latestSimResult)") && app.includes("updateOptionBadges(false)") && app.includes("updateOptionBadges(true)"));
});

test("신호등 기준: 자금 수명·목표·세금 부담 문구", () => {
  const app = read("app.js");
  for (const t of ["자금 수명", "목표 월 생활비", "세금·보험료 부담", "금융자산 소진", "전 기간 충족"]) assert.ok(app.includes(t), t);
});
