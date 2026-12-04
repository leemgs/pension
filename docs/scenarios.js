(function () {
  "use strict";
  const root = document.getElementById("caseTopics");
  const chips = document.getElementById("topicChips");
  const search = document.getElementById("caseSearch");
  if (!root || !window.SimulatorCases) return;
  const data = window.SimulatorCases.groups();
  let active = "all";

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function link(text, href, cls) {
    const a = el("a", cls || "btn", text);
    a.href = href;
    return a;
  }
  function matches(g, q) {
    if (!q) return true;
    const hay = [g.title, g.desc, g.insight, g.guideLabel].concat(g.cases.map((c) => c.short + " " + c.title)).join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every((w) => hay.indexOf(w) !== -1);
  }

  function renderChips() {
    chips.textContent = "";
    const total = data.reduce((n, t) => n + t.groups.reduce((m, g) => m + g.cases.length, 0), 0);
    const mk = (id, label, n) => {
      const b = el("button", "chip" + (active === id ? " active" : ""), label + " " + n);
      b.type = "button";
      b.setAttribute("aria-pressed", String(active === id));
      b.addEventListener("click", () => { active = id; render(); });
      chips.appendChild(b);
    };
    mk("all", "전체", total);
    data.forEach((t) => mk(t.topic.id, t.topic.icon + " " + t.topic.title, t.groups.reduce((m, g) => m + g.cases.length, 0)));
  }

  function render() {
    renderChips();
    root.textContent = "";
    const q = search.value.trim();
    let shown = 0;
    data.forEach((t) => {
      if (active !== "all" && active !== t.topic.id) return;
      const gs = t.groups.filter((g) => matches(g, q));
      if (!gs.length) return;
      const sec = el("section", "topic-section");
      sec.id = "topic-" + t.topic.id;
      sec.appendChild(el("h3", "topic-title", t.topic.icon + " " + t.topic.title));
      if (t.topic.desc) sec.appendChild(el("p", "topic-desc", t.topic.desc));
      gs.forEach((g) => {
        shown++;
        const card = el("div", "scn-card");
        card.appendChild(el("h3", null, g.title));
        card.appendChild(el("p", null, g.desc));
        if (g.insight) card.appendChild(el("p", "scn-insight", "📊 " + g.insight));
        const row = el("div", "scn-actions");
        if (g.compare) row.appendChild(link("나란히 비교", "compare.html?cases=" + g.compare, "btn btn-primary"));
        g.cases.forEach((c) => row.appendChild(link(c.short, "simulation.html?case=" + c.id)));
        (g.links || []).forEach((l) => row.appendChild(link(l.text, l.href)));
        card.appendChild(row);
        sec.appendChild(card);
      });
      root.appendChild(sec);
    });
    if (!shown) root.appendChild(el("p", "topic-empty", "조건에 맞는 사례가 없습니다."));
  }

  search.addEventListener("input", render);
  const h = (location.hash || "").replace("#topic-", "");
  if (data.some((t) => t.topic.id === h)) active = h;
  render();
})();
