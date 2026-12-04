/* 공통 상단 메뉴: 모든 페이지에서 <nav id="siteNav"></nav> 자리에 삽입됩니다. */
(function () {
  var items = [
    { href: "wizard.html", label: "🚀 시작 마법사" },
    { href: "index.html", label: "📊 시뮬레이터" },
    { href: "scenarios.html", label: "🗂️ 시나리오" },
    { href: "compare.html", label: "⚖️ 비교" },
    { href: "overview.html", label: "🗺️ 한눈에 보기" },
    { href: "guide.html", label: "📖 사용 가이드" },
    { href: "manual.html", label: "📘 사용자 매뉴얼" },
    { href: "assumptions.html", label: "📐 가정·세법 기준" },
    { href: "rules.html", label: "🧾 법령·제도 기준" },
    { href: "verify.html", label: "✅ 교차 검증" },
    { href: "learn.html", label: "📚 연금·투자 가이드" },
    { href: "tax-credit.html", label: "🧮 세액공제 계산기" },
    { href: "year-end.html", label: "📅 연말 점검" },
    { href: "financial-income.html", label: "💰 금융소득 관리" },
    { href: "bridge.html", label: "🌉 소득 공백 브리지" },
    { href: "basic-pension.html", label: "🧓 기초연금" },
    { href: "np-extend.html", label: "🏛️ 국민연금 추가납부" },
    { href: "gift.html", label: "🎁 증여세·상속세" },
    { href: "severance.html", label: "🏦 퇴직금 IRP 이전" },
    { href: "nhis.html", label: "🩺 퇴직 후 건강보험" },
    { href: "links.html", label: "🔗 참고 링크" },
  ];
  var cur = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  if (cur.indexOf("learn") === 0) cur = "learn.html"; // learn-*.html 하위 페이지도 같은 메뉴로 강조
  var el = document.getElementById("siteNav");
  if (!el) return;
  el.className = "site-nav";
  el.setAttribute("aria-label", "주 메뉴");
  el.innerHTML = items
    .map(function (it) {
      var on = it.href === cur ? ' class="active" aria-current="page"' : "";
      return '<a href="' + it.href + '"' + on + ">" + it.label + "</a>";
    })
    .join("");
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
})();
