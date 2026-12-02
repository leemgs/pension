const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const read = (f) => fs.readFileSync(path.join(docs, f), "utf-8");
const AREAS = [["work", "life-work.html"], ["health", "life-health.html"], ["finance", "life-finance.html"], ["family", "life-family.html"], ["relation", "life-relation.html"], ["leisure", "life-leisure.html"]];

test("6개 영역 페이지와 과정 소개 페이지가 각각 고유한 주소로 존재한다", () => {
  for (const [, f] of AREAS.concat([["hub", "life-design.html"]])) assert.ok(fs.existsSync(path.join(docs, f)), f);
  assert.strictEqual(new Set(AREAS.map((a) => a[1])).size, 6);
});

test("모든 생애설계 페이지의 탭 메뉴가 7개 주소(소개+6영역)를 가리킨다", () => {
  for (const f of AREAS.map((a) => a[1]).concat("life-design.html")) {
    const html = read(f);
    const tabs = html.slice(html.indexOf('class="life-tabs"'), html.indexOf("</nav>", html.indexOf('class="life-tabs"')));
    for (const [, g] of AREAS) assert.ok(tabs.includes('href="' + g + '"'), f + " → " + g);
    assert.ok(tabs.includes('href="life-design.html"'), f);
    assert.ok(tabs.includes('aria-current="page"'), f + " 현재 페이지 표시");
  }
});

test("영역 페이지에는 점검 항목·실천 팁·계획 입력이 있다", () => {
  for (const [id, f] of AREAS) {
    const html = read(f);
    assert.ok(html.includes('data-life-area="' + id + '"'), f);
    assert.ok((html.match(/data-life-check="/g) || []).length >= 6, f + " 점검 항목");
    assert.ok((html.match(/class="callout tip"/g) || []).length >= 4, f + " 팁");
    for (const k of ["now", "mid", "end"]) assert.ok(html.includes('data-life-plan="' + k + '"'), f + " " + k);
    assert.ok(html.includes('src="life.js"'), f);
  }
});

test("과정 소개 페이지: 6영역 카드의 총 항목 수가 영역 페이지와 같다", () => {
  const hub = read("life-design.html");
  for (const [id, f] of AREAS) {
    const total = (read(f).match(/data-life-check="/g) || []).length;
    assert.ok(hub.includes('data-life-card="' + id + '" data-total="' + total + '"'), id);
    assert.ok(hub.includes('href="' + f + '"'), id);
  }
  for (const t of ["DX부문", "집합", "8시간", "도입 강의"]) assert.ok(hub.includes(t), t);
});

test("상단 메뉴에 55세 생애설계가 있다", () => {
  assert.ok(read("nav.js").includes('href: "life-design.html"'));
});

test("life.js: 점수·단계·저장소 오류 처리", () => {
  const store = {};
  const sb = { console, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } } };
  sb.globalThis = sb; sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read("life.js"), sb);
  const L = sb.LifeDesign;
  assert.strictEqual(L.score([true, false, true, true], 4), 3);
  assert.strictEqual(L.score([true, true], 6), 2);
  assert.strictEqual(L.level(0), "미점검");
  assert.strictEqual(L.level(0.8), "잘 준비됨");
  store[L.KEY] = "{깨진 JSON";
  assert.deepStrictEqual(JSON.parse(JSON.stringify(L.load())), {});
  const bad = { console, localStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } } };
  bad.globalThis = bad; bad.window = bad; vm.createContext(bad); vm.runInContext(read("life.js"), bad);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(bad.LifeDesign.load())), {});
});
