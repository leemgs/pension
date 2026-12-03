const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const docs = path.join(__dirname, "..", "docs");
const sb = { console };
sb.globalThis = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(docs, "gift.js"), "utf8"), sb);
const G = sb.SimulatorGift;
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + " vs " + b);

test("세율표 손계산: 과세표준 1억 = 1,000만, 3억 = 5,000만, 6억 = 1.2억, 12억 = 3.2억", () => {
  close(G.bracket(10000), 1000);
  close(G.bracket(30000), 30000 * 0.2 - 1000);
  close(G.bracket(60000), 60000 * 0.3 - 6000);
  close(G.bracket(120000), 120000 * 0.4 - 16000);
  close(G.bracket(0), 0); close(G.bracket(-5), 0);
});

test("성년 자녀 5천만원은 0원, 1억은 (1억−5천만) × 10%", () => {
  close(G.giftOne({ amount: 5000, relation: "adult" }).tax, 0);
  close(G.giftOne({ amount: 10000, relation: "adult" }).tax, 500);
  close(G.giftOne({ amount: 10000, relation: "minor" }).tax, 800);   // (1억−2천만) × 10%
  close(G.giftOne({ amount: 60000, relation: "spouse" }).tax, 0);
  close(G.giftOne({ amount: 70000, relation: "spouse" }).tax, 1000);
});

test("혼인·출산 추가공제: 5천+1억=1.5억까지 0원, 이미 쓴 만큼 줄어든다", () => {
  close(G.giftOne({ amount: 15000, relation: "adult", marriage: true }).tax, 0);
  const r = G.giftOne({ amount: 20000, relation: "adult", marriage: true });
  close(r.tax, 500);                                  // 과세표준 5천만 → 10%
  const used = G.giftOne({ amount: 15000, relation: "adult", marriage: true, marriageUsed: 4000 });
  close(used.marriageDeduction, 6000); close(used.taxable, 15000 - 5000 - 6000);
  assert.strictEqual(G.giftOne({ amount: 15000, relation: "minor", marriage: true }).marriageDeduction, 0); // 성년 자녀만
});

test("신고세액공제 3%, 10년 내 기존 증여는 합산하되 이전 세액은 뺀다", () => {
  const a = G.giftOne({ amount: 10000, relation: "adult", report: true });
  close(a.reportCredit, 15); close(a.payable, 485);
  const p = G.giftOne({ amount: 10000, relation: "adult", prior10y: 5000 });   // 기존 5천은 공제 안, 이번 1억 전체 과세
  close(p.taxable, 10000); close(p.tax, 1000);
  assert.strictEqual(p.deductionLeft, 0);
});

test("부모 각각 증여(증여자별 공제): 같은 금액이면 한 명이 주는 것보다 세금이 적다", () => {
  const one = G.giftSplit({ amount: 20000, relation: "adult", donors: 1 });
  const two = G.giftSplit({ amount: 20000, relation: "adult", donors: 2 });
  assert.ok(two.tax < one.tax);
  close(one.tax, 15000 * 0.2 - 1000);                  // 과세표준 1.5억 → 2,000
  close(two.tax, 1000);                                // 각 1억 → (1억−5천만) × 10% = 500씩
});

test("부모 각각 + 혼인공제 합산 한도", () => {
  const s = G.giftSplit({ amount: 30000, relation: "adult", donors: 2, marriage: true });
  close(s.marriageDeduction, 10000);                   // 1억 한도 합산
  close(s.rows[0].tax, 0); close(s.rows[1].tax, 1000); // 첫 증여자: 1.5억 전부 공제, 둘째: 1.5억 − 5천만 → 과세 1억 → 1,000
});

test("상속세 간이: 10억(배우자 있음) 0원, 15억은 (15−10)억 × 20% − 1천만", () => {
  close(G.estate({ estate: 100000, spouse: true }).tax, 0);
  close(G.estate({ estate: 150000, spouse: true }).tax, 50000 * 0.2 - 1000);
  close(G.estate({ estate: 100000, spouse: false }).tax, 50000 * 0.2 - 1000);
  close(G.estate({ estate: 150000, spouse: true, report: true }).reportCredit, G.estate({ estate: 150000, spouse: true }).tax * 0.03);
});

test("이상한 입력도 깨지지 않는다", () => {
  const r = G.giftSplit({ amount: "x", relation: "zzz", donors: 99 });
  assert.ok(isFinite(r.tax) && r.donors === 4);
  assert.ok(isFinite(G.estate({ estate: -5 }).tax));
});

test("페이지·메뉴·기준 표 연결", () => {
  const html = fs.readFileSync(path.join(docs, "gift.html"), "utf8");
  assert.ok(html.includes('id="gfForm"') && html.includes('src="gift.js"') && html.includes('id="estBig"'));
  assert.ok(fs.readFileSync(path.join(docs, "nav.js"), "utf8").includes('href: "gift.html"'));
  assert.ok(fs.readFileSync(path.join(docs, "rules.js"), "utf8").includes("gift-deduct"));
});
