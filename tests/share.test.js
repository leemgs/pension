// 공유 링크(docs/share.js) 검증: 왕복, 크기, 안전성(손상·위험 키·과대 입력)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const mk = (extra) => {
  const sb = Object.assign({ console, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Uint8Array, Buffer }, extra || {});
  sb.globalThis = sb;
  vm.createContext(sb);
  for (const f of ["taxrates", "engine", "share"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
  return sb;
};
const sb = mk();
const E = sb.SimulatorEngine, S = sb.SimulatorShare, T = S._test;
const clone = (o) => JSON.parse(JSON.stringify(o));
const defaults = () => E.createDefaultState();

function customState() {
  const st = defaults();
  st.meta.currentAge = 57; st.meta.endAge = 92; st.meta.inflationRate = 3.1; st.meta.title = "우리 가족 계획";
  st.assets.dcPension.currentBalance = 321.5; st.assets.stockPortfolio.dividendRate = 5.5; st.assets.isa.enabled = true; st.assets.isa.monthlyContrib = 1.2;
  st.target.enabled = true; st.target.netMonthly = 6.5; st.target.spending.enabled = true;
  st.events = [{ label: "자녀 결혼 지원", age: 63, amount: 100, kind: "out" }, { label: "상속", age: 70, amount: 200, kind: "in" }];
  st.assets.housing.enabled = false;
  return st;
}

test("왕복: 인코딩한 링크를 복원하면 같은 설정이 된다 (계획 이름은 기본 제외)", async () => {
  const st = customState();
  const enc = await S.encodeState(st, defaults());
  assert.match(enc, /^v1[dr]\.[A-Za-z0-9_-]+$/);
  const back = await S.decodeState(enc, defaults());
  const expected = clone(st); expected.meta.title = defaults().meta.title;
  assert.strictEqual(JSON.stringify(back), JSON.stringify(expected));
  // 이름 포함 옵션
  const back2 = await S.decodeState(await S.encodeState(st, defaults(), { includeTitle: true }), defaults());
  assert.strictEqual(back2.meta.title, "우리 가족 계획");
});

test("복원한 설정으로 계산하면 원본과 같은 결과가 나온다", async () => {
  const st = customState();
  const back = await S.decodeState(await S.encodeState(st, defaults(), { includeTitle: true }), defaults());
  const a = E.runSimulation(clone(st)), b = E.runSimulation(clone(back));
  assert.strictEqual(a.summary.finalNetWorth, b.summary.finalNetWorth);
  assert.strictEqual(a.summary.avgNetCif, b.summary.avgNetCif);
});

test("기본값과 같으면 아주 짧고, 변경이 많아도 압축으로 줄어든다", async () => {
  const e0 = await S.encodeState(defaults(), defaults());
  assert.ok(e0.length < 20, `기본 상태: ${e0.length}자`);
  const big = customState();
  Object.keys(big.assets).forEach((k) => Object.keys(big.assets[k]).forEach((p) => { if (typeof big.assets[k][p] === "number") big.assets[k][p] += 1.11; }));
  const full = JSON.stringify(big).length;
  const enc = await S.encodeState(big, defaults());
  assert.ok(enc.length < full * 0.6, `압축 효과: ${enc.length} < ${full}×0.6`);
  assert.ok(enc.length < 4000, `실사용 길이: ${enc.length}`);
});

test("압축을 못 쓰는 환경에서도 만들고 열 수 있다 (비압축 대체 경로)", async () => {
  const noStreams = mk({ CompressionStream: undefined, DecompressionStream: undefined, Response: undefined });
  const S2 = noStreams.SimulatorShare, E2 = noStreams.SimulatorEngine;
  const st = customState();
  const enc = await S2.encodeState(st, E2.createDefaultState());
  assert.ok(enc.startsWith("v1r."), "비압축 태그");
  const back = await S2.decodeState(enc, E2.createDefaultState());
  assert.strictEqual(back.assets.dcPension.currentBalance, 321.5);
  // 압축 링크는 압축을 못 쓰는 환경에서 명확한 오류
  const zEnc = await S.encodeState(st, defaults());
  if (zEnc.startsWith("v1d.")) await assert.rejects(() => S2.decodeState(zEnc, E2.createDefaultState()), /압축/);
});

test("잘못된 입력은 거부한다 (빈 값·형식·버전·손상·과대)", async () => {
  const D = defaults();
  await assert.rejects(() => S.decodeState("", D), /비어/);
  await assert.rejects(() => S.decodeState("hello", D), /형식/);
  await assert.rejects(() => S.decodeState("v9d.AAAA", D), /버전/);
  await assert.rejects(() => S.decodeState("v1r.@@@@", D), /형식/);
  await assert.rejects(() => S.decodeState("v1r." + Buffer.from("not json").toString("base64url"), D), /손상/);
  await assert.rejects(() => S.decodeState("v1d.AAAA", D), /손상/);
  await assert.rejects(() => S.decodeState("v1d." + Buffer.from("garbage bytes not deflate").toString("base64url"), D), /손상/);
  await assert.rejects(() => S.decodeState("v1r." + "A".repeat(130000), D), /너무/);
  const huge = Buffer.from(JSON.stringify({ meta: { x: "a".repeat(250000) } })).toString("base64url");
  await assert.rejects(() => S.decodeState("v1r." + huge, D), /너무/);
});

test("안전성: __proto__·constructor 키와 허용되지 않은 최상위 키는 무시한다", async () => {
  const evil = '{"meta":{"currentAge":61,"__proto__":{"polluted":true}},"__proto__":{"polluted2":true},"constructor":{"prototype":{"polluted3":true}},"evil":{"a":1},"assets":{"isa":{"enabled":true,"constructor":{"x":1}}}}';
  const enc = "v1r." + Buffer.from(evil).toString("base64url");
  const back = await S.decodeState(enc, defaults());
  assert.strictEqual(back.meta.currentAge, 61); assert.strictEqual(back.assets.isa.enabled, true);
  assert.strictEqual(({}).polluted, undefined); assert.strictEqual(({}).polluted2, undefined); assert.strictEqual(({}).polluted3, undefined);
  assert.ok(!("evil" in back), "허용되지 않은 최상위 키 제거");
  assert.ok(!Object.prototype.hasOwnProperty.call(back.meta, "__proto__"));
});

test("events 검증: 개수·길이·타입을 제한한다", async () => {
  const evs = [{ label: "x".repeat(200), age: "62.4", amount: "abc", kind: "weird" }, "문자열", null, { label: "ok", age: 70, amount: 5e9, kind: "in" }]
    .concat(Array.from({ length: 100 }, (_, i) => ({ label: "e" + i, age: 60, amount: 1, kind: "out" })));
  const enc = "v1r." + Buffer.from(JSON.stringify({ events: evs })).toString("base64url");
  const back = await S.decodeState(enc, defaults());
  assert.ok(back.events.length <= 50);
  assert.strictEqual(back.events[0].label.length, 40); assert.strictEqual(back.events[0].age, 62); assert.strictEqual(back.events[0].amount, 0); assert.strictEqual(back.events[0].kind, "out");
  assert.ok(back.events.every((e) => e.amount <= 1e6 && e.amount >= 0));
});

test("parseHash: #s=...&k=v 형식만 읽고 패널 id는 무시한다", () => {
  assert.strictEqual(S.parseHash("#s=v1r.abc").s, "v1r.abc");
  assert.strictEqual(S.parseHash("#s=v1r.abc&open=npPanel").open, "npPanel");
  assert.strictEqual(Object.keys(S.parseHash("#npPanel")).length, 0);
  assert.strictEqual(Object.keys(S.parseHash("")).length, 0);
});

test("diff/applyDiff: 배열은 통째로 교체하고 기본값과 같은 값은 담지 않는다", () => {
  const d = T.diff({ a: 1, b: { c: 2, d: [1, 2] }, e: 5 }, { a: 1, b: { c: 3, d: [1] }, e: 5 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(d)), { b: { c: 2, d: [1, 2] } });
  assert.strictEqual(T.diff({ a: 1 }, { a: 1 }), undefined);
  const merged = T.applyDiff({ a: 1, b: { c: 3, d: [1] } }, { b: { d: [9] } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(merged)), { a: 1, b: { c: 3, d: [9] } });
});

test("공유 링크 생성 시 압축하기 전 복원 크기 제한을 지킨다", async () => {
  const state = defaults();
  state.meta.synthetic = "a".repeat(210000);
  await assert.rejects(() => S.encodeState(state, defaults()), /너무/);
});

test("압축 API가 있지만 deflate-raw를 지원하지 않으면 비압축 링크를 생성한다", async () => {
  const partial = mk({ CompressionStream: function () { throw new TypeError("unsupported format"); } });
  const state = partial.SimulatorEngine.createDefaultState();
  state.meta.title = "synthetic";
  const enc = await partial.SimulatorShare.encodeState(state, partial.SimulatorEngine.createDefaultState(), { includeTitle: true });
  assert.ok(enc.startsWith("v1r."));
  const back = await partial.SimulatorShare.decodeState(enc, partial.SimulatorEngine.createDefaultState());
  assert.strictEqual(back.meta.title, "synthetic");
});
