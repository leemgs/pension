// 가이드 사례(4% 법칙·은퇴 설계): 사례가 가이드가 말하는 교훈을 실제로 재현하는지 검증
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sb = { console, setTimeout };
sb.globalThis = sb;
vm.createContext(sb);
for (const f of ["taxrates", "engine", "cases", "analysis"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb);
const E = sb.SimulatorEngine, C = sb.SimulatorCases, A = sb.SimulatorAnalysis;
const clone = (o) => JSON.parse(JSON.stringify(o));
const run = (id) => E.runSimulation(clone(C.get(id).build(E)));

test("모든 가이드 사례의 check가 통과하고 id·비교 링크가 일관된다", () => {
  assert.ok(C.list.length >= 12);
  const ids = new Set(C.list.map((c) => c.id));
  assert.strictEqual(ids.size, C.list.length, "id 중복 없음");
  for (const c of C.list) {
    if (c.compare) c.compare.split(",").forEach((x) => assert.ok(ids.has(x), `${c.id}: compare의 ${x} 없음`));
    assert.ok(c.guide && /\.html(#.+)?$/.test(c.guide), `${c.id}: guide 링크`);
    if (c.check) { const r = c.check(run(c.id)); assert.strictEqual(r.ok, true, `${c.id}: ${r.text}`); }
  }
});

test("4% 법칙: 일시 지출이 없으면 90세까지 유지, 있으면 더 일찍 소진된다", () => {
  const base = run("rule4-base"), ev = run("rule4-events");
  const last = (r) => r.yearlyRecords[r.yearlyRecords.length - 1].balances.financialTotal;
  assert.ok(last(base) > 100, "기본 사례는 90세에도 자산이 남음");
  assert.ok(last(ev) < 1e-6, "일시 지출 사례는 소진");
  // 첫해 월 인출 약 100만원, 이후 물가만큼 증가
  const first = base.yearlyRecords[0].ps, second = base.yearlyRecords[1].ps;
  assert.ok(Math.abs(first - 1.0) < 0.05, `첫해 월 인출 ${first}`);
  assert.ok(Math.abs(second / first - 1.022) < 0.003, "매년 물가(2.2%)만큼 증가");
  // 일시 지출이 두 개 반영됨
  assert.strictEqual(ev.yearlyRecords.filter((y) => y.eventOut > 0).length, 2);
  assert.ok(A.analyzeWarnings(ev, C.get("rule4-events").build(E)).some((w) => w.text.includes("금융자산이") && w.text.includes("소진")));
});

test("은퇴 설계: 일정 → 곡선 → 곡선+일시 지출 순으로 종료 자산이 줄고 마지막은 목표 미달", () => {
  const flat = run("plan-flat"), curve = run("plan-curve"), ev = run("plan-events");
  assert.strictEqual(flat.summary.shortfallYears, 0);
  assert.strictEqual(curve.summary.shortfallYears, 0);
  assert.ok(flat.summary.finalFinancialBalance > curve.summary.finalFinancialBalance, "곡선(후기 의료·돌봄비)은 일정보다 종료 자산이 적다");
  assert.ok(curve.summary.finalFinancialBalance > ev.summary.finalFinancialBalance);
  assert.ok(ev.summary.shortfallYears > 0 && ev.summary.firstShortfallAge > 80, "일시 지출 사례는 고령기에 목표 미달");
  // 곡선 사례의 후기 목표(85세)는 일정 사례(4.0)보다 크다: 3.2 + 1.0×1.03^7
  const t85 = curve.yearlyRecords.find((y) => y.age === 85).target, tf = flat.yearlyRecords.find((y) => y.age === 85).target;
  assert.ok(t85 > tf, `85세 목표 ${t85} > ${tf}`);
});

test("사례 상태는 공유 링크로도 왕복된다 (events·생활비 곡선 포함)", async () => {
  const sb2 = { console, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Uint8Array, Buffer };
  sb2.globalThis = sb2; vm.createContext(sb2);
  for (const f of ["taxrates", "engine", "cases", "share"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "docs", f + ".js"), "utf-8"), sb2);
  const S = sb2.SimulatorShare, E2 = sb2.SimulatorEngine, C2 = sb2.SimulatorCases;
  const st = C2.get("plan-events").build(E2);
  const back = await S.decodeState(await S.encodeState(st, E2.createDefaultState(), { includeTitle: true }), E2.createDefaultState());
  const a = E2.runSimulation(clone(st)), b = E2.runSimulation(clone(back));
  assert.strictEqual(a.summary.finalFinancialBalance, b.summary.finalFinancialBalance);
  assert.strictEqual(a.summary.shortfallYears, b.summary.shortfallYears);
});
