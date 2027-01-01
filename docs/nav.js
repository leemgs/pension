/* 공통 상단 메뉴: 모든 페이지에서 <nav id="siteNav"></nav> 자리에 삽입됩니다.
 * 19개 화면을 목적별 묶음(펼침 메뉴)으로 보여 줍니다. 자주 쓰는 두 화면은 바로 누를 수 있게 둡니다.
 * 키보드: Tab으로 이동, Enter/Space로 펼치기, Esc로 닫기. 바깥을 누르면 닫힙니다. */
(function () {
  var groups = [
    { label: "🏠 홈", items: [{ href: "index.html", label: "🏠 홈", desc: "모든 메뉴를 한 화면에서 고르기" }] },
    { label: "📊 시뮬레이션", items: [{ href: "simulation.html", label: "📊 시뮬레이션", desc: "내 노후 현금흐름 계산" }] },
    { label: "🧭 계획하기", items: [
      { href: "wizard.html", label: "🚀 시작 마법사", desc: "질문 몇 개로 첫 플랜 만들기" },
      { href: "retire-plan.html", label: "📆 정년 준비 일정", desc: "퇴직 전후 할 일과 놓치면 안 되는 기한" },
      { href: "overview.html", label: "🗺️ 한눈에 보기", desc: "핵심 숫자·할 일·기준값 그래프" },
      { href: "scenarios.html", label: "🗂️ 시나리오", desc: "예시 은퇴 플랜 바로 열기" },
      { href: "compare.html", label: "⚖️ 비교", desc: "플랜 여러 개 나란히 비교" },
    ] },
    { label: "🧮 계산기", items: [
      { href: "year-end.html", label: "📅 연말 점검", desc: "12월 31일 전에 챙길 것" },
      { href: "tax-credit.html", label: "🧮 세액공제 계산기", desc: "연금저축·IRP 환급액" },
      { href: "financial-income.html", label: "💰 금융소득 관리", desc: "2,000만원 종합과세 기준" },
      { href: "bridge.html", label: "🌉 소득 공백 브리지", desc: "퇴직~연금 사이 생활비" },
      { href: "severance.html", label: "🏦 퇴직금 IRP 이전", desc: "연금으로 받으면 퇴직소득세 30~40% 절감" },
      { href: "nhis.html", label: "🩺 퇴직 후 건강보험", desc: "임의계속·지역·피부양자" },
      { href: "basic-pension.html", label: "🧓 기초연금", desc: "수급 가능 여부·금액" },
      { href: "np-extend.html", label: "🏛️ 국민연금 추가납부", desc: "퇴직 후 보험료 더 내면 연금 증가" },
      { href: "gift.html", label: "🎁 증여세·상속세", desc: "자녀 증여·상속 세금" },
    ] },
    { label: "📚 배우기", items: [
      { href: "learn.html", label: "📚 연금·투자 가이드", desc: "계좌별 핵심 정리" },
      { href: "guide.html", label: "📖 사용 가이드", desc: "화면별 쓰는 법" },
      { href: "manual.html", label: "📘 사용자 매뉴얼", desc: "입력 항목 자세히" },
      { href: "links.html", label: "🔗 참고 링크", desc: "공식 사이트 모음" },
    ] },
    { label: "📐 기준·검증", items: [
      { href: "assumptions.html", label: "📐 가정·세법 기준", desc: "연도별 요율·계산 가정" },
      { href: "rules.html", label: "🧾 법령·제도 기준", desc: "출처와 확인 상태" },
      { href: "verify.html", label: "✅ 교차 검증", desc: "공식 계산기와 대조" },
    ] },
  ];
  // 다른 테스트·도구가 쓰는 평면 목록(예전 형식 유지)
  var items = [];
  groups.forEach(function (g) { g.items.forEach(function (it) { items.push(it); }); });
  window.SiteNavItems = items;
  window.SiteNavGroups = groups; // 홈(index.html)이 메뉴 카드를 그릴 때 씁니다

  var cur = (location.pathname.split("/").pop() || "index.html").toLowerCase(); // 폴더 주소(/pension/)는 홈
  if (cur.indexOf("learn") === 0) cur = "learn.html"; // learn-*.html 하위 페이지도 같은 메뉴로 강조
  var el = document.getElementById("siteNav");
  if (!el) return;
  el.className = "site-nav grouped";
  el.setAttribute("aria-label", "주 메뉴");
  var esc = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); };

  el.innerHTML = groups.map(function (g, gi) {
    var active = g.items.some(function (it) { return it.href === cur; });
    if (g.items.length === 1) {
      var it = g.items[0];
      return '<a href="' + it.href + '"' + (active ? ' class="active" aria-current="page"' : "") + ">" + esc(it.label) + "</a>";
    }
    var curItem = g.items.filter(function (it) { return it.href === cur; })[0];
    return '<div class="nav-group' + (active ? " active" : "") + '">' +
      '<button type="button" class="nav-btn" aria-expanded="false" aria-controls="navPanel' + gi + '">' + esc(g.label) +
      (curItem ? '<span class="nav-cur"> · ' + esc(curItem.label.replace(/^\S+\s/, "")) + "</span>" : "") + '<span class="nav-caret" aria-hidden="true">▾</span></button>' +
      '<div class="nav-panel" id="navPanel' + gi + '" hidden>' + g.items.map(function (it) {
        var on = it.href === cur;
        return '<a href="' + it.href + '"' + (on ? ' class="active" aria-current="page"' : "") + "><b>" + esc(it.label) + "</b><small>" + esc(it.desc) + "</small></a>";
      }).join("") + "</div></div>";
  }).join("");

  function closeAll(except) {
    Array.prototype.forEach.call(el.querySelectorAll(".nav-group"), function (g) {
      if (g === except) return;
      g.classList.remove("open");
      g.querySelector(".nav-btn").setAttribute("aria-expanded", "false");
      g.querySelector(".nav-panel").hidden = true;
    });
  }
  Array.prototype.forEach.call(el.querySelectorAll(".nav-group"), function (g) {
    var btn = g.querySelector(".nav-btn"), panel = g.querySelector(".nav-panel");
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = !g.classList.contains("open");
      closeAll(g);
      g.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      panel.hidden = !open;
      if (open) { var first = panel.querySelector("a"); if (first && e.detail === 0) first.focus(); } // 키보드로 열면 첫 항목에 초점
    });
  });
  document.addEventListener("click", function (e) { if (!el.contains(e.target)) closeAll(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var open = el.querySelector(".nav-group.open");
    closeAll();
    if (open) open.querySelector(".nav-btn").focus();
  });

  // 낮/밤 모드 전환(우측 상단). 선택은 이 브라우저에 저장되고, 모든 페이지에 적용됩니다.
  var root = document.documentElement;
  var tb = document.createElement("button");
  tb.type = "button";
  tb.className = "nav-theme";
  function syncTheme() {
    var light = root.getAttribute("data-theme") === "light";
    tb.textContent = light ? "🌙 밤 모드" : "☀️ 낮 모드";
    tb.setAttribute("aria-label", light ? "어두운 화면(밤 모드)으로 바꾸기" : "밝은 화면(낮 모드)으로 바꾸기");
    tb.title = tb.getAttribute("aria-label");
  }
  tb.addEventListener("click", function () {
    var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("pension_theme", next); } catch (_) {}
    syncTheme();
    var ev;
    try { ev = new CustomEvent("themechange", { detail: { theme: next } }); } catch (_) { ev = document.createEvent("CustomEvent"); ev.initCustomEvent("themechange", false, false, { theme: next }); }
    window.dispatchEvent(ev); // 캔버스 그래프가 새 색으로 다시 그려지도록
  });
  syncTheme();

  // 글자 크게 / 보통 글자 전환
  var fb = document.createElement("button");
  fb.type = "button";
  fb.className = "nav-theme nav-font";
  function syncFont() {
    var big = root.getAttribute("data-font") === "large";
    fb.innerHTML = big ? "가<small>가</small> 보통 글자" : "<small>가</small>가 글자 크게";
    fb.setAttribute("aria-pressed", String(big));
    fb.setAttribute("aria-label", big ? "글자를 보통 크기로" : "글자를 크게 보기");
    fb.title = fb.getAttribute("aria-label");
  }
  fb.addEventListener("click", function () {
    var big = root.getAttribute("data-font") !== "large";
    if (big) root.setAttribute("data-font", "large"); else root.removeAttribute("data-font");
    try { localStorage.setItem("pension_font", big ? "large" : "normal"); } catch (_) {}
    syncFont();
    var ev;
    try { ev = new CustomEvent("themechange", { detail: { font: big ? "large" : "normal" } }); } catch (_) { ev = document.createEvent("CustomEvent"); ev.initCustomEvent("themechange", false, false, {}); }
    window.dispatchEvent(ev); // 캔버스 그래프 크기 다시 계산
  });
  syncFont();
  el.appendChild(fb);
  el.appendChild(tb);

  // 접속 코드 게이트가 있을 때만 '잠금' 버튼 표시 (같은 탭에서 허용 상태를 지우고 다시 잠급니다)
  if (window.SiteAuth && location.protocol !== "file:") {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "nav-lock";
    b.textContent = "🔒 잠금";
    b.title = "이 탭의 접근 허용을 해제하고 접속 코드 입력 화면으로 돌아갑니다.";
    b.addEventListener("click", function () { window.SiteAuth.lock(); });
    el.appendChild(b);
  }

  // 최근 본 화면 기록(홈의 '최근 본 화면' 바로가기에 사용) — 저장이 안 되는 브라우저는 조용히 넘어갑니다.
  var RECENT_KEY = "pension_recent_v1";
  var labelByHref = {};
  items.forEach(function (it) { labelByHref[it.href] = it.label; });
  function recordRecent(href) {
    if (!href || href === "index.html" || !labelByHref[href]) return;
    try {
      var list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      if (!Array.isArray(list)) list = [];
      list = list.filter(function (x) { return x && x.href && x.href !== href; });
      list.unshift({ href: href, ts: Date.now() });
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
    } catch (_) {}
  }
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    var href = (a.getAttribute("href") || "").split("#")[0].split("?")[0];
    recordRecent(href);
  });
  recordRecent(cur);
})();

/* 시각화 레이어 로더: 전 페이지 공통 메뉴(nav.js)에서 viz.css/viz.js를 한 번만 불러옵니다.
   수치는 각 페이지 본문 값만 쓰고 출처 캡션을 붙입니다(assets/viz.js 참고). */
(function () {
  try {
    if (typeof document === "undefined" || !document.head || !document.createElement) return;
    if (document.querySelector && document.querySelector('link[data-viz="1"]')) return;
    var base = "";
    var cs = document.currentScript;
    if (cs && cs.src) base = cs.src.replace(/[^/]*$/, "");
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = base + "assets/viz.css"; link.setAttribute("data-viz", "1");
    document.head.appendChild(link);
    var script = document.createElement("script");
    script.src = base + "assets/viz.js"; script.defer = true;
    document.head.appendChild(script);
  } catch (_) { /* 시각화는 보조 레이어라 실패해도 본문·계산은 그대로 동작합니다 */ }
})();
