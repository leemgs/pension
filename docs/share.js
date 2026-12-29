/* 공유 링크: 현재 설정을 URL 해시(#s=...)에 담아 보내고 받는 쪽에서 복원합니다.
 * - 기본값과 다른 항목만 담아(diff) 줄이고, 가능하면 deflate 압축(CompressionStream) 후 base64url로 인코딩합니다.
 * - 해시(#)는 서버로 전송되지 않지만 브라우저 기록·메신저에는 남습니다. 입력한 금액이 그대로 들어 있으므로 신뢰하는 사람에게만 보내세요.
 * - 받은 값은 신뢰하지 않습니다: 허용된 최상위 키만 쓰고, 위험한 키(__proto__ 등)를 제거하며, 크기·타입을 제한합니다. */
(function (global) {
  "use strict";

  var VERSION = "v1";
  var MAX_ENCODED = 120000;   // 인코딩된 문자열 최대 길이
  var MAX_DECODED = 200000;   // 복원 JSON 최대 길이(바이트)
  var TOP_KEYS = ["meta", "target", "taxConfig", "assets", "events", "spouse", "unemployment", "nhisContinue", "basicPension"];
  var BAD_KEYS = { "__proto__": 1, "constructor": 1, "prototype": 1 };

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /** 기본값과 다른 잎(leaf)만 남긴 객체. 배열은 통째로 비교. 같으면 undefined. */
  function diff(state, def) {
    if (isObj(state) && isObj(def)) {
      var out = {}, any = false;
      Object.keys(state).forEach(function (k) {
        var d = diff(state[k], def[k]);
        if (d !== undefined) { out[k] = d; any = true; }
      });
      return any ? out : undefined;
    }
    return same(state, def) ? undefined : state;
  }

  /** def에 diff를 깊게 덮어씀(배열·원시값은 교체). 새 객체를 반환. */
  function applyDiff(def, d) {
    if (isObj(def) && isObj(d)) {
      var out = clone(def);
      Object.keys(d).forEach(function (k) {
        if (BAD_KEYS[k]) return;
        out[k] = k in def ? applyDiff(def[k], d[k]) : clone(d[k]);
      });
      return out;
    }
    return clone(d);
  }

  /** 받은 데이터를 정리: 허용 키만, 위험 키 제거, events 항목 검증. */
  function sanitize(obj) {
    if (!isObj(obj)) throw new Error("설정 형식이 올바르지 않습니다.");
    var out = {};
    TOP_KEYS.forEach(function (k) { if (k in obj) out[k] = obj[k]; });
    (function strip(v) {
      if (Array.isArray(v)) { v.forEach(strip); return; }
      if (!isObj(v)) return;
      Object.keys(v).forEach(function (k) { if (BAD_KEYS[k]) delete v[k]; else strip(v[k]); });
    })(out);
    if ("events" in out) {
      var evs = Array.isArray(out.events) ? out.events : [];
      out.events = evs.slice(0, 50).filter(isObj).map(function (e) {
        var o = {
          label: String(e.label == null ? "" : e.label).slice(0, 40),
          age: Math.round(Number(e.age)) || 0,
          amount: isFinite(Number(e.amount)) ? Math.max(0, Math.min(1e6, Number(e.amount))) : 0,
          kind: e.kind === "in" ? "in" : "out",
        };
        var yrs = Math.max(1, Math.min(60, Math.round(Number(e.years)) || 1));
        if (yrs > 1) o.years = yrs;           // 반복 이벤트(기본값 1은 생략해 기존 링크와 같게 유지)
        if (e.fixed === true) o.fixed = true; // 물가 연동 안 함
        var gr = Number(e.growth);
        if (isFinite(gr) && gr !== 0) o.growth = Math.max(-20, Math.min(30, gr)); // 연 추가 인상률(%)
        return o;
      });
    }
    // 추가 근로 구간(재취업 계획): 최대 10개, 숫자 범위 제한
    if (out.assets && isObj(out.assets.earnedIncome) && "phases" in out.assets.earnedIncome) {
      var ph = Array.isArray(out.assets.earnedIncome.phases) ? out.assets.earnedIncome.phases : [];
      var clampN = function (v, lo, hi) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0; };
      out.assets.earnedIncome.phases = ph.slice(0, 10).filter(isObj).map(function (p) {
        return { startAge: Math.round(clampN(p.startAge, 0, 110)), years: Math.round(clampN(p.years, 0, 60)), monthlyGross: clampN(p.monthlyGross, 0, 100), change: clampN(p.change, -30, 30) };
      });
    }
    // 배우자(부부 합산) 설정: 허용 필드만, 있는 값만 숫자 범위 제한(diff는 일부 필드만 담으므로 없는 필드를 채우지 않음)
    if ("spouse" in out) {
      var sp = isObj(out.spouse) ? out.spouse : {};
      var cl = function (v, lo, hi) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; };
      var pick = function (src, spec) {
        var o = {};
        if (!isObj(src)) return o;
        Object.keys(spec).forEach(function (k) {
          if (!(k in src)) return;
          var t = spec[k];
          if (t === "bool") o[k] = src[k] === true;
          else if (Array.isArray(t)) o[k] = t[2] ? Math.round(cl(src[k], t[0], t[1])) : cl(src[k], t[0], t[1]);
          else if (t === "nhis") o[k] = src[k] === "dependent" ? "dependent" : "regional";
        });
        return o;
      };
      var o2 = pick(sp, { enabled: "bool", ageDiff: [-20, 20, true], nhisMode: "nhis" });
      if ("np" in sp) o2.np = pick(sp.np, { enabled: "bool", startAge: [60, 70], monthlyAmountAtStart: [0, 20], linkToInflation: "bool", taxableRatio: [0, 100] });
      if ("work" in sp) o2.work = pick(sp.work, { enabled: "bool", startAge: [0, 110, true], workYears: [0, 60, true], monthlyGrossSalary: [0, 100] });
      out.spouse = o2;
    }
    // 실업급여 설정: 허용 필드만, 있는 값만 범위 제한
    if ("unemployment" in out) {
      var un = isObj(out.unemployment) ? out.unemployment : {};
      var clu = function (v, lo, hi) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; };
      var ou = {};
      if ("enabled" in un) ou.enabled = un.enabled === true;
      if ("eligible" in un) ou.eligible = un.eligible === true;
      if ("startAge" in un) ou.startAge = Math.round(clu(un.startAge, 20, 100));
      if ("startMonth" in un) ou.startMonth = Math.round(clu(un.startMonth, 0, 11));
      if ("monthlyAvgWage" in un) ou.monthlyAvgWage = clu(un.monthlyAvgWage, 0, 100);
      if ("insuredYears" in un) ou.insuredYears = clu(un.insuredYears, 0, 50);
      if ("reemployMonths" in un) ou.reemployMonths = Math.round(clu(un.reemployMonths, 0, 11));
      out.unemployment = ou;
    }
    // 기초연금 설정
    if ("basicPension" in out) {
      var bpS = isObj(out.basicPension) ? out.basicPension : {};
      var clb = function (v, lo, hi) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; };
      var ob = {};
      if ("enabled" in bpS) ob.enabled = bpS.enabled === true;
      if ("startAge" in bpS) ob.startAge = Math.round(clb(bpS.startAge, 55, 100));
      if ("monthly" in bpS) ob.monthly = clb(bpS.monthly, 0, 2);
      if ("linkToInflation" in bpS) ob.linkToInflation = bpS.linkToInflation === true;
      out.basicPension = ob;
    }
    // 건강보험 임의계속가입 설정
    if ("nhisContinue" in out) {
      var nc = isObj(out.nhisContinue) ? out.nhisContinue : {};
      var cln = function (v, lo, hi) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; };
      var on = {};
      if ("enabled" in nc) on.enabled = nc.enabled === true;
      if ("startAge" in nc) on.startAge = Math.round(cln(nc.startAge, 20, 100));
      if ("startMonth" in nc) on.startMonth = Math.round(cln(nc.startMonth, 0, 11));
      if ("monthlyAvgWage" in nc) on.monthlyAvgWage = cln(nc.monthlyAvgWage, 0, 100);
      if ("burdenPct" in nc) on.burdenPct = Number(nc.burdenPct) >= 75 ? 100 : 50;
      out.nhisContinue = on;
    }
    if (out.meta && typeof out.meta.title === "string") out.meta.title = out.meta.title.slice(0, 60);
    return out;
  }

  // ---- base64url ----
  function bytesToB64url(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    var b64 = typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlToBytes(str) {
    if (!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error("링크 형식이 올바르지 않습니다.");
    var b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function hasStreams() { return typeof CompressionStream === "function" && typeof DecompressionStream === "function" && typeof Response === "function"; }
  var noop = function () {};
  async function deflate(bytes) {
    var cs = new CompressionStream("deflate-raw");
    var w = cs.writable.getWriter(); w.write(bytes).catch(noop); w.close().catch(noop);
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }
  async function inflate(bytes) {
    var ds = new DecompressionStream("deflate-raw");
    var w = ds.writable.getWriter(); w.write(bytes).catch(noop); w.close().catch(noop); // 손상된 입력의 오류는 읽기 쪽에서 처리
    var reader = ds.readable.getReader(), chunks = [], total = 0;
    try {
      for (;;) {
        var r = await reader.read();
        if (r.done) break;
        total += r.value.length;
        if (total > MAX_DECODED) { try { await reader.cancel(); } catch (_) {} throw new Error("설정이 너무 큽니다."); }
        chunks.push(r.value);
      }
    } catch (e) {
      if (e && /너무 큽니다/.test(e.message)) throw e;
      throw new Error("공유 링크가 손상되었습니다.");
    }
    var out = new Uint8Array(total), off = 0;
    chunks.forEach(function (c) { out.set(c, off); off += c.length; });
    return out;
  }
  function utf8(str) { return new TextEncoder().encode(str); }
  function fromUtf8(bytes) { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }

  /**
   * 상태를 링크용 문자열로 인코딩합니다.
   * opts: { includeTitle=false, compress=true }. defaults는 기본 상태(diff 기준).
   */
  async function encodeState(state, defaults, opts) {
    opts = opts || {};
    var st = clone(state);
    if (!opts.includeTitle && defaults && defaults.meta) st.meta.title = defaults.meta.title;
    var d = sanitize(diff(sanitize(st), sanitize(clone(defaults || {}))) || {});
    var json = JSON.stringify(d);
    var bytes = utf8(json), tag = "r", payload = bytes;
    if (bytes.length > MAX_DECODED) throw new Error("설정이 너무 커서 링크로 만들 수 없습니다. 상태 파일 내보내기를 이용하세요.");
    if (opts.compress !== false && hasStreams()) {
      try {
        var z = await deflate(bytes);
        if (z.length < bytes.length) { payload = z; tag = "d"; }
      } catch (_) { /* deflate-raw 미지원 환경에서는 비압축 링크 사용 */ }
    }
    var enc = VERSION + tag + "." + bytesToB64url(payload);
    if (enc.length > MAX_ENCODED) throw new Error("설정이 너무 커서 링크로 만들 수 없습니다. 상태 파일 내보내기를 이용하세요.");
    return enc;
  }

  /** 링크 문자열을 상태 diff로 복원해 defaults에 적용한 전체 상태를 반환합니다. 실패 시 예외. */
  async function decodeState(encoded, defaults) {
    if (typeof encoded !== "string" || !encoded) throw new Error("공유 링크가 비어 있습니다.");
    if (encoded.length > MAX_ENCODED) throw new Error("공유 링크가 너무 깁니다.");
    var m = /^(v\d+)([dr])\.(.*)$/.exec(encoded);
    if (!m) throw new Error("공유 링크 형식이 올바르지 않습니다.");
    if (m[1] !== VERSION) throw new Error("지원하지 않는 링크 버전입니다(" + m[1] + "). 보낸 분께 새 링크를 요청하세요.");
    var bytes = b64urlToBytes(m[3]);
    if (m[2] === "d") {
      if (!hasStreams()) throw new Error("이 브라우저는 압축된 링크를 열 수 없습니다. 최신 브라우저를 사용하세요.");
      bytes = await inflate(bytes);
    } else if (bytes.length > MAX_DECODED) throw new Error("설정이 너무 큽니다.");
    var obj;
    try { obj = JSON.parse(fromUtf8(bytes)); } catch (_) { throw new Error("공유 링크가 손상되었습니다."); }
    var clean = sanitize(obj);
    return applyDiff(defaults, clean);
  }

  /** 주소의 해시에서 파라미터를 읽습니다(#s=...&k=v). '='이 없으면 패널 id로 취급(빈 객체). */
  function parseHash(hash) {
    var h = String(hash || "").replace(/^#/, "");
    var out = {};
    if (h.indexOf("=") === -1) return out;
    h.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1);
    });
    return out;
  }

  global.SimulatorShare = {
    encodeState: encodeState, decodeState: decodeState, parseHash: parseHash,
    _test: { diff: diff, applyDiff: applyDiff, sanitize: sanitize, MAX_ENCODED: MAX_ENCODED },
  };
})(typeof window !== "undefined" ? window : globalThis);
