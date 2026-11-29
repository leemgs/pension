const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "cases"]) {
  const p = path.join(docs, f + ".js");
  if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, "utf8"), sb);
}
const C = sb.SimulatorCases;

test("모든 가이드 사례가 정확히 한 주제 묶음에 속한다", () => {
  const seen = [];
  C.groups().forEach((t) => t.groups.forEach((g) => g.cases.forEach((c) => seen.push(c.id))));
  assert.strictEqual(seen.slice().sort().join(), C.list.map((c) => c.id).sort().join());
  assert.strictEqual(new Set(seen).size, seen.length);
  assert.ok(!C.groups().some((t) => t.topic.id === "etc"), "묶음 정의에 빠진 사례(기타)가 없어야 함");
});

test("묶음 정의의 compare 키가 사례와 일치하고 비교 링크가 유효하다", () => {
  C.groups().forEach((t) => t.groups.forEach((g) => {
    assert.ok(g.cases.length > 0, g.key);
    if (g.compare) {
      assert.strictEqual(g.compare, g.cases.map((c) => c.id).join(","));
    }
    g.cases.forEach((c) => assert.ok(C.get(c.id)));
  }));
});

test("시나리오 페이지가 스크립트를 불러오고 컨테이너를 가진다", () => {
  const html = fs.readFileSync(path.join(docs, "scenarios.html"), "utf8");
  assert.ok(html.includes('id="caseTopics"'));
  assert.ok(html.includes('src="cases.js"') && html.includes('src="scenarios.js"'));
  assert.ok(html.includes("preset=1") && html.includes("preset=3"));
});
