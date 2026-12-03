const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb; sb.window = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "severance", "gift", "debt", "nhis", "basic", "npextend", "verify"]) vm.runInContext(fs.readFileSync(path.join(docs, f + ".js"), "utf8"), sb);
const V = sb.SimulatorVerify;

test("교차 검증 표의 모든 행이 손계산과 일치한다", () => {
  const res = V.evaluate();
  assert.ok(res.length >= 12);
  const bad = res.filter((r) => !r.ok).map((r) => r.title + " " + r.value + " vs " + r.expected);
  assert.strictEqual(bad.join("; "), "");
});

test("각 행에 산식 설명과 공식 모의계산 링크가 있다", () => {
  for (const r of V.evaluate()) {
    assert.ok(r.how && r.how.length > 10, r.title);
    assert.ok(/^https:\/\//.test(r.site[1]), r.title);
  }
});

test("기대값은 코드가 아니라 상수(손계산)이다", () => {
  const src = fs.readFileSync(path.join(docs, "verify.js"), "utf8");
  const exp = [...src.matchAll(/expected:\s*([0-9.]+)/g)];
  assert.ok(exp.length >= 12);
});

test("페이지·메뉴 연결", () => {
  const html = fs.readFileSync(path.join(docs, "verify.html"), "utf8");
  assert.ok(html.includes('id="vfBody"') && html.includes('src="verify.js"'));
  for (const f of ["engine", "severance", "gift", "debt", "nhis", "basic", "npextend"]) assert.ok(html.includes('src="' + f + '.js"'), f);
  assert.ok(fs.readFileSync(path.join(docs, "nav.js"), "utf8").includes('href: "verify.html"'));
});
