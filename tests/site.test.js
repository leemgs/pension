// 사이트 무결성: 모든 HTML의 내부 링크·스크립트·스타일 파일과 #앵커가 실제로 존재하는지 확인합니다.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const DOCS = path.join(__dirname, "..", "docs");
const allHtml = fs.readdirSync(DOCS).filter((f) => f.endsWith(".html"));
// 예전 주소를 새 주소로 넘기기만 하는 페이지(<meta name="redirect-to">)는 일반 페이지 점검에서 뺍니다.
const isRedirect = (f) => /<meta name="redirect-to" content="([^"]+)"/.test(fs.readFileSync(path.join(DOCS, f), "utf-8"));
const pages = allHtml.filter((f) => !isRedirect(f));
const read = (f) => fs.readFileSync(path.join(DOCS, f), "utf-8");
const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

function refs(html) {
  return [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^(https?:|mailto:|data:|javascript:)/.test(u));
}

// 로컬 서버(server.py)가 만드는 선택 파일: 저장소에는 없고(.gitignore), 페이지가 onerror로 없을 때를 처리합니다.
const OPTIONAL = new Set(["data/embedded_state.js"]);

test("모든 페이지의 내부 링크와 리소스가 존재한다", () => {
  const broken = [];
  for (const f of pages) {
    const html = read(f);
    for (const ref of refs(html)) {
      if (OPTIONAL.has(ref)) continue;
      const [rawPath, hash] = ref.split("#");
      const file = rawPath.split("?")[0] || f; // "#id"만 있는 링크는 자기 자신
      const target = path.join(DOCS, file);
      if (!fs.existsSync(target)) { broken.push(`${f} → ${ref} (파일 없음)`); continue; }
      if (hash && file.endsWith(".html") && !ids(read(file)).has(hash)) broken.push(`${f} → ${ref} (앵커 없음)`);
    }
  }
  assert.deepStrictEqual(broken, []);
});

test("선택 파일(개인 저장 데이터)은 없어도 되도록 처리되고 저장소에 올라가지 않는다", () => {
  for (const f of pages) {
    const html = read(f);
    if (html.includes('src="data/embedded_state.js"')) assert.ok(/src="data\/embedded_state\.js"\s+onerror=/.test(html), f + ": onerror 대체 처리 필요");
  }
  const ignore = fs.readFileSync(path.join(__dirname, "..", ".gitignore"), "utf-8");
  for (const p of ["docs/data/last_state.json", "docs/data/embedded_state.js", "docs/data/presets/"]) assert.ok(ignore.includes(p), p + " 가 .gitignore에 없음");
});

test("상단 메뉴(nav.js)의 모든 항목이 실제 페이지를 가리킨다", () => {
  const nav = read("nav.js");
  const hrefs = [...nav.matchAll(/href:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 8);
  for (const h of hrefs) assert.ok(fs.existsSync(path.join(DOCS, h)), `${h} 없음`);
});

test("모든 페이지에 제목·언어·뷰포트 메타와 면책/메뉴가 있다", () => {
  for (const f of pages) {
    const html = read(f);
    assert.match(html, /<html lang="ko"/, `${f}: lang`);
    assert.match(html, /<title>[^<]{3,}<\/title>/, `${f}: title`);
    assert.match(html, /name="viewport"/, `${f}: viewport`);
    assert.match(html, /id="siteNav"/, `${f}: 메뉴`);
  }
});

test("모든 페이지가 <head> 안에서 접속 코드 게이트(assets/site.js)를 불러온다", () => {
  for (const f of pages) {
    const html = read(f);
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    assert.ok(head.includes('src="assets/site.js"'), `${f}: site.js 없음`);
    // 게이트는 다른 스크립트·스타일보다 먼저 실행되어야 깜빡임 없이 가려집니다.
    const gate = head.indexOf("assets/site.js");
    const firstStyle = head.indexOf("<link");
    assert.ok(firstStyle === -1 || gate < firstStyle, `${f}: site.js가 스타일보다 앞이어야 함`);
  }
});

test("초대 전용 사이트: 모든 페이지가 noindex이고 robots.txt가 전체 차단한다", () => {
  for (const f of pages) assert.match(read(f), /<meta name="robots" content="[^"]*noindex/, `${f}: noindex 없음`);
  const robots = read("robots.txt");
  assert.match(robots, /User-agent:\s*\*\s*\nDisallow:\s*\/\s*$/m, "나머지 모든 로봇은 차단");
  // 링크 미리보기 로봇만 허용하고, 검색엔진(구글·네이버·빙·다음)은 허용 목록에 없어야 합니다.
  for (const bot of ["Googlebot", "Yeti", "bingbot", "Daumoa"]) assert.ok(!new RegExp("User-agent:\\s*" + bot, "i").test(robots), bot + " 허용 금지");
  assert.match(robots, /User-agent:\s*kakaotalk-scrap\s*\nAllow:\s*\//);
});

test("개인 식별 정보(작성자 이름)가 사이트에 없다", () => {
  // 이름 자체를 저장소에 남기지 않도록 유니코드 이스케이프로 표기합니다.
  const author = "\uc720\uc2b9\ud601";
  for (const f of fs.readdirSync(DOCS).filter((x) => /\.(html|js|css|json)$/.test(x))) {
    assert.ok(!read(f).includes(author), `${f}에 작성자 이름이 있음`);
  }
});

test("묶음 메뉴: 모든 페이지가 메뉴에 한 번씩 있고 묶음은 7개 이하", () => {
  const nav = read("nav.js");
  const hrefs = [...nav.matchAll(/href:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(new Set(hrefs).size, hrefs.length, "중복 메뉴");
  const main = pages.filter((f) => !/^learn-/.test(f));
  for (const f of main) assert.ok(hrefs.includes(f), f + " 가 메뉴에 없음");
  const groups = (nav.match(/\{ label: "/g) || []).length;
  assert.ok(groups <= 7, "묶음이 너무 많음: " + groups);
});

test("홈(index.html)은 예전 시뮬레이션 주소(쿼리·해시)를 simulation.html로 넘긴다", () => {
  const html = read("index.html");
  assert.match(html, /location\.replace\("simulation\.html" \+ location\.search \+ location\.hash\)/);
  assert.ok(html.indexOf("location.replace") < html.indexOf('src="assets/site.js"'), "다른 스크립트보다 먼저 넘겨야 함");
  assert.ok(fs.existsSync(path.join(DOCS, "simulation.html")));
});

test("예전 주소 simulator.html은 쿼리·해시를 유지한 채 simulation.html로 넘긴다", () => {
  const stub = read("simulator.html");
  assert.match(stub, /<meta name="redirect-to" content="simulation\.html"/);
  assert.match(stub, /location\.replace\("simulation\.html" \+ location\.search \+ location\.hash\)/);
  assert.match(stub, /noindex/);
  for (const f of allHtml.filter(isRedirect)) assert.ok(fs.existsSync(path.join(DOCS, read(f).match(/<meta name="redirect-to" content="([^"]+)"/)[1])), f);
});

test("카카오톡 미리보기: 주요 페이지에 OG 제목·설명·이미지(1200×630)", () => {
  for (const f of ["index.html", "simulation.html", "retire-plan.html", "wizard.html", "overview.html", "year-end.html"]) {
    const h = read(f);
    for (const p of ["og:title", "og:description", "og:image", "og:url"]) assert.match(h, new RegExp(`<meta property="${p}" content="[^"]+"`), `${f}: ${p}`);
    assert.match(h, /og:image" content="https:\/\/leemgs\.github\.io\/pension\/assets\/og-image\.png"/);
  }
  const png = fs.readFileSync(path.join(DOCS, "assets", "og-image.png"));
  assert.strictEqual(png.readUInt32BE(16), 1200);
  assert.strictEqual(png.readUInt32BE(20), 630);
});
