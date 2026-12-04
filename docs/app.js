// -*- coding: utf-8 -*-
/**
 * 노후 현금흐름(CIF) 시뮬레이션 UI 컨트롤러 & 고해상도 캔버스 차트 렌더러
 */

(function () {
  "use strict";

  const STORAGE_KEY_LAST = "fi_cif_simulator_last_state_v1";
  const STORAGE_KEY_PRESETS = "fi_cif_simulator_presets_v1";

  // 현재 테마(낮/밤)의 CSS 변수 값. 캔버스는 CSS 변수를 직접 못 읽어서 그릴 때마다 읽습니다.
  const cssVar = (name, fallback) => {
    try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch (_) { return fallback; }
  };
  const ASSET_COLORS = {
    salary: "#14b8a6",  // 근로소득 (틸/민트)
    np: "#3b82f6",      // 국민연금
    dc: "#06b6d4",      // 퇴직연금 DC
    irp: "#10b981",     // IRP
    ps: "#8b5cf6",      // 연금저축
    priv: "#6366f1",    // 개인연금
    stock: "#f59e0b",   // 주식투자액
    housing: "#ec4899", // 주택연금
    isa: "#84cc16",     // ISA
  };

  let currentState = window.SimulatorEngine.createDefaultState();
  let savedPresets = [];
  let latestSimResult = null;
  let serverAvailable = false;
  let saveTimer = null;
  let showHouseInBalanceChart = false;

  // 아코디언 열림 상태 기억
  const collapsedCardMap = {
    earnedIncome: false,
    nationalPension: false,
    dcPension: false,
    irp: true,
    pensionSavings: true,
    privatePension: false,
    stockPortfolio: false,
    isa: true,
    housing: false,
  };

  // 결과 화면 숫자 표시: 계산은 백만원 단위로 하고, 화면에는 '만원' 정수로 보여 줍니다(9.53 → "953").
  // (digits 인자는 예전 호출과의 호환용이며 쓰지 않습니다.)
  function fmtMillion(val, digits = 2) { // eslint-disable-line no-unused-vars
    const man = Math.round((Number(val) || 0) * 100);
    return (Object.is(man, -0) ? 0 : man).toLocaleString("ko-KR");
  }
  // 그래프 축 눈금: 1억(=100백만) 이상은 '억', 그 아래는 '만'
  function fmtAxisMoney(million) {
    const v = Number(million) || 0;
    if (Math.abs(v) >= 100) { const e = v / 100; return (Math.abs(e) >= 10 ? Math.round(e) : Math.round(e * 10) / 10) + "억"; }
    return Math.round(v * 100).toLocaleString("ko-KR") + "만";
  }

  function fmtKoreanMoneyHint(millionVal) {
    const num = Number(millionVal) || 0;
    const manwon = Math.round(num * 100); // 1백만원 = 100만원
    if (Math.abs(manwon) === 0) return "0원";
    if (Math.abs(manwon) >= 10000) {
      const eok = Math.floor(Math.abs(manwon) / 10000);
      const remMan = Math.abs(manwon) % 10000;
      const sign = manwon < 0 ? "-" : "";
      return remMan > 0
        ? `${sign}${eok}억 ${remMan.toLocaleString()}만원`
        : `${sign}${eok}억원`;
    }
    return `${manwon.toLocaleString()}만원`;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  // 기본 상태와 병합하여 누락된 필드 보완
  function mergeWithDefaultState(loaded) {
    const def = window.SimulatorEngine.createDefaultState();
    if (!loaded || typeof loaded !== "object") return def;
    const target = loaded.state ? loaded.state : loaded;

    if (target.meta) Object.assign(def.meta, target.meta);
    if (target.target) Object.assign(def.target, target.target);
    def.target.priorityOrder = window.SimulatorEngine.normalizeOrder(
      def.target.priorityOrder
    );
    if (Array.isArray(target.events)) def.events = deepClone(target.events);
    if (target.basicPension && typeof target.basicPension === "object") {
      Object.assign(def.basicPension, target.basicPension);
    }
    if (target.nhisContinue && typeof target.nhisContinue === "object") {
      Object.assign(def.nhisContinue, target.nhisContinue);
    }
    if (target.unemployment && typeof target.unemployment === "object") {
      Object.assign(def.unemployment, target.unemployment);
    }
    if (target.spouse && typeof target.spouse === "object") {
      const sp = target.spouse;
      Object.assign(def.spouse, sp);
      def.spouse.np = Object.assign({}, window.SimulatorEngine.createDefaultState().spouse.np, sp.np || {});
      def.spouse.work = Object.assign({}, window.SimulatorEngine.createDefaultState().spouse.work, sp.work || {});
    }
    if (target.taxConfig) {
      // 예전 저장본(rateYear 없음)은 당시 요율로 고정해 결과가 달라지지 않게 함
      window.SimulatorEngine.migrateTaxConfig(target.taxConfig);
      Object.assign(def.taxConfig, target.taxConfig);
    }
    if (target.assets) {
      for (const key of Object.keys(def.assets)) {
        if (target.assets[key]) {
          Object.assign(def.assets[key], target.assets[key]);
        }
      }
    }
    return def;
  }

  // 저장 상태 표시 배지 업데이트
  function setSaveStatus(text, isSaving = false) {
    const el = document.getElementById("saveStatusText");
    const badge = document.getElementById("saveStatusBadge");
    if (!el || !badge) return;
    el.textContent = text;
    if (isSaving) {
      badge.style.color = "var(--accent-amber)";
      badge.style.borderColor = "rgba(245, 158, 11, 0.4)";
    } else {
      badge.style.color = "var(--accent-emerald)";
      badge.style.borderColor = "rgba(16, 185, 129, 0.35)";
    }
  }

  // 초기 데이터 부트스트랩 (서버 API -> embedded_state.js -> localStorage -> 기본값 순)
  async function bootstrapStateAndPresets() {
    let loadedLast = null;
    let loadedPresets = null;

    // 1) 로컬 Python 서버 API 시도
    try {
      if (location.protocol === "file:") throw new Error("file protocol: no server");
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          serverAvailable = true;
          if (data.lastState) loadedLast = data.lastState;
          if (Array.isArray(data.presets) && data.presets.length > 0) {
            loadedPresets = data.presets;
          }
        }
      }
    } catch (_) {
      serverAvailable = false;
    }

    // 2) data/embedded_state.js (단독 HTML 실행 또는 다른 PC 이동 직후)
    //    주의: 내장 프리셋은 브라우저에 저장된 사용자 시나리오가 없을 때만 사용합니다.
    let embeddedPresets = null;
    if (window.__PORTABLE_STORAGE__) {
      if (!loadedLast && window.__PORTABLE_STORAGE__.lastState) {
        loadedLast = window.__PORTABLE_STORAGE__.lastState;
      }
      if (
        Array.isArray(window.__PORTABLE_STORAGE__.presets) &&
        window.__PORTABLE_STORAGE__.presets.length > 0
      ) {
        embeddedPresets = window.__PORTABLE_STORAGE__.presets;
      }
    }

    // 3) 브라우저 localStorage 확인
    try {
      const localRaw = localStorage.getItem(STORAGE_KEY_LAST);
      if (localRaw) {
        const parsedLocal = JSON.parse(localRaw);
        // 서버/파일 상태보다 최신이거나 서버 상태가 없으면 사용
        if (
          !loadedLast ||
          (parsedLocal.updatedAt &&
            loadedLast.updatedAt &&
            parsedLocal.updatedAt > loadedLast.updatedAt)
        ) {
          loadedLast = parsedLocal;
        }
      }
      if (!loadedPresets) {
        const localPresetsRaw = localStorage.getItem(STORAGE_KEY_PRESETS);
        if (localPresetsRaw) {
          const parsedP = JSON.parse(localPresetsRaw);
          if (Array.isArray(parsedP) && parsedP.length > 0) {
            loadedPresets = parsedP;
          }
        }
      }
    } catch (_) { }

    if (!loadedPresets && embeddedPresets) loadedPresets = embeddedPresets;

    if (loadedLast) {
      currentState = mergeWithDefaultState(loadedLast);
    } else {
      currentState = window.SimulatorEngine.createDefaultState();
    }

    if (loadedPresets && loadedPresets.length > 0) {
      savedPresets = loadedPresets;
    } else {
      savedPresets = window.SimulatorEngine.getSamplePresets();
      // 서버가 켜져 있으면 샘플 프리셋과 초기 상태를 서버 파일에도 최초 기록
      if (serverAvailable) {
        try {
          await fetch("/api/presets/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lastState: currentState,
              presets: savedPresets,
            }),
          });
        } catch (_) { }
      }
    }

    saveToLocalStorageOnly();
    setSaveStatus(
      serverAvailable
        ? "마지막 세팅 복원됨 (폴더 자동저장 활성)"
        : "마지막 세팅 복원됨 (브라우저 저장 활성)"
    );
  }

  // 딥링크(?case=, ?preset=)로 연 화면은 '보기 전용'입니다: 사용자의 마지막 작업 상태를 덮어쓰지 않도록
  // 마지막 상태(localStorage·서버) 저장을 하지 않습니다. 시나리오 저장(프리셋)은 그대로 동작합니다.
  let ephemeralView = false;

  function saveToLocalStorageOnly() {
    try {
      if (!ephemeralView) {
        const wrapper = {
          updatedAt: new Date().toISOString(),
          state: currentState,
        };
        localStorage.setItem(STORAGE_KEY_LAST, JSON.stringify(wrapper));
      }
      localStorage.setItem(STORAGE_KEY_PRESETS, JSON.stringify(savedPresets));
    } catch (_) { }
  }

  // 상태 변경 시 자동 저장 (디바운스)
  function scheduleAutoSave() {
    saveToLocalStorageOnly();
    if (ephemeralView) {
      setSaveStatus("보기 전용 사례 (내 작업 상태는 그대로 보존됨)");
      return;
    }
    setSaveStatus("변경사항 저장 중...", true);

    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (serverAvailable) {
        try {
          const res = await fetch("/api/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ state: currentState }),
          });
          if (res.ok) {
            const nowStr = new Date().toLocaleTimeString("ko-KR", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });
            setSaveStatus(`자동 저장됨 (${nowStr})`);
            return;
          }
        } catch (_) { }
      }
      setSaveStatus("자동 저장됨 (로컬)");
    }, 250);
  }

  // 창 종료 직전 마지막 세팅 즉시 전송 보장
  window.addEventListener("beforeunload", () => {
    saveToLocalStorageOnly();
    if (!ephemeralView && serverAvailable && navigator.sendBeacon) {
      const blob = new Blob([JSON.stringify({ state: currentState })], {
        type: "application/json",
      });
      navigator.sendBeacon("/api/state", blob);
    }
  });

  // =========================================================================
  // UI 컨트롤 생성 헬퍼
  // =========================================================================

  // 도움말 버튼: 라벨 옆 "?"를 누르면 설명이 펼쳐집니다.
  function attachHelp(wrap, labelLine, label) {
    const text = window.SimulatorHelp ? window.SimulatorHelp.find(String(label)) : "";
    if (!text) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "help-btn";
    btn.textContent = "?";
    btn.title = text;
    btn.setAttribute("aria-label", "도움말: " + label);
    btn.setAttribute("aria-expanded", "false");
    const pop = document.createElement("div");
    pop.className = "help-pop";
    pop.hidden = true;
    pop.textContent = text;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      btn.setAttribute("aria-expanded", String(!pop.hidden));
    });
    const first = labelLine.firstChild;
    if (first && first.nextSibling) labelLine.insertBefore(btn, first.nextSibling);
    else labelLine.appendChild(btn);
    wrap.appendChild(pop);
  }

  function createSliderNumberRow({
    label,
    value,
    min,
    max,
    step,
    unit,
    isMoney = false,
    syncRole = "",
    onChange,
  }) {
    const wrap = document.createElement("div");
    wrap.className = "control-row";

    const labelLine = document.createElement("div");
    labelLine.className = "control-label-line";

    const titleSpan = document.createElement("span");
    titleSpan.textContent = label;

    const hintSpan = document.createElement("span");
    hintSpan.className = "control-hint";
    const updateHint = (v) => {
      if (isMoney) {
        hintSpan.textContent = fmtKoreanMoneyHint(v);
      } else {
        hintSpan.textContent = `${v}${unit}`;
      }
    };
    updateHint(value);

    labelLine.appendChild(titleSpan);
    labelLine.appendChild(hintSpan);

    const inputsRow = document.createElement("div");
    inputsRow.className = "control-inputs";

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.value = String(value);

    const numWrap = document.createElement("div");
    numWrap.className = "num-input-wrap";

    const numInput = document.createElement("input");
    numInput.type = "number";
    numInput.className = "num-input";
    numInput.step = String(step);
    numInput.value = String(value);

    const suffix = document.createElement("span");
    suffix.className = "unit-suffix";
    suffix.textContent = unit;

    numWrap.appendChild(numInput);
    numWrap.appendChild(suffix);

    slider.addEventListener("input", () => {
      const v = Number(slider.value);
      numInput.value = String(v);
      updateHint(v);
      onChange(v);
    });

    numInput.addEventListener("input", () => {
      const v = Number(numInput.value);
      if (!Number.isNaN(v)) {
        slider.value = String(Math.max(min, Math.min(max, v)));
        updateHint(v);
        onChange(v);
      }
    });

    inputsRow.appendChild(slider);
    inputsRow.appendChild(numWrap);

    if (syncRole) {
      wrap.dataset.syncRole = syncRole;
    }
    wrap._setTitle = (newLabel) => {
      titleSpan.textContent = newLabel;
    };
    wrap._setValue = (newVal) => {
      slider.value = String(newVal);
      numInput.value = String(newVal);
      updateHint(newVal);
    };
    wrap.appendChild(labelLine);
    wrap.appendChild(inputsRow);
    attachHelp(wrap, labelLine, label);

    const rangeMsg = document.createElement("div");
    rangeMsg.className = "range-msg";
    rangeMsg.hidden = true;
    wrap.appendChild(rangeMsg);
    const checkRange = (v) => {
      const bad = Number.isFinite(v) && (v < min || v > max);
      rangeMsg.hidden = !bad;
      numInput.classList.toggle("invalid", bad);
      if (bad) rangeMsg.textContent = `⚠️ 권장 범위(${min}~${max}${unit})를 벗어났습니다. 입력값과 단위를 다시 확인하세요.`;
    };
    numInput.addEventListener("input", () => checkRange(Number(numInput.value)));
    return wrap;
  }

  function createSelectRow({ label, value, options, onChange }) {
    const wrap = document.createElement("div");
    wrap.className = "control-row";

    const labelLine = document.createElement("div");
    labelLine.className = "control-label-line";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = label;
    labelLine.appendChild(titleSpan);

    const select = document.createElement("select");
    select.className = "select-input";
    for (const opt of options) {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      if (String(opt.value) === String(value)) o.selected = true;
      select.appendChild(o);
    }

    select.addEventListener("change", () => {
      onChange(select.value);
    });

    wrap.appendChild(labelLine);
    attachHelp(wrap, labelLine, label);
    wrap.appendChild(select);
    return wrap;
  }

  function createCheckboxRow({ label, checked, onChange }) {
    const row = document.createElement("label");
    row.className = "checkbox-row";
    row.style.cursor = "pointer";

    const span = document.createElement("span");
    span.textContent = label;

    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = Boolean(checked);
    chk.addEventListener("change", () => {
      onChange(chk.checked);
    });

    row.appendChild(span);
    const hp = window.SimulatorHelp ? window.SimulatorHelp.find(String(label)) : "";
    if (hp) row.title = hp;
    row.appendChild(chk);
    return row;
  }

  // =========================================================================
  // 좌측 패널 렌더링 (프리셋, 글로벌 설정, 7대 자산 카드)
  // =========================================================================

  function renderPresetList() {
    const container = document.getElementById("presetListContainer");
    if (!container) return;
    container.innerHTML = "";

    if (!savedPresets || savedPresets.length === 0) {
      const empty = document.createElement("div");
      empty.style.fontSize = "12px";
      empty.style.color = "var(--text-muted)";
      empty.textContent = "저장된 상태가 없습니다. 위 입력창에 이름을 넣고 저장해 보세요.";
      container.appendChild(empty);
      return;
    }

    for (const preset of savedPresets) {
      const item = document.createElement("div");
      item.className = "preset-item";

      const info = document.createElement("div");
      info.className = "preset-info";
      info.title = "클릭하면 이 상태 조합을 불러옵니다.";

      const nameEl = document.createElement("div");
      nameEl.className = "preset-name";
      nameEl.textContent = preset.name;

      const descEl = document.createElement("div");
      descEl.className = "preset-desc";
      descEl.textContent = preset.description || "저장된 시뮬레이션 상태 조합";

      info.appendChild(nameEl);
      info.appendChild(descEl);

      info.addEventListener("click", () => {
        currentState = mergeWithDefaultState(deepClone(preset.state));
        rebuildAllControls();
        recalculateAndRender();
        scheduleAutoSave();
        setSaveStatus(`'${preset.name}' 불러옴`);
      });

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "4px";

      const loadBtn = document.createElement("button");
      loadBtn.className = "btn";
      loadBtn.style.padding = "4px 8px";
      loadBtn.style.fontSize = "11.5px";
      loadBtn.textContent = "불러오기";
      loadBtn.addEventListener("click", () => info.click());

      const delBtn = document.createElement("button");
      delBtn.className = "btn btn-danger";
      delBtn.style.padding = "4px 7px";
      delBtn.style.fontSize = "11.5px";
      delBtn.textContent = "✕";
      delBtn.title = "이 프리셋 삭제";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await handleDeletePreset(preset.name);
      });

      actions.appendChild(loadBtn);
      actions.appendChild(delBtn);

      item.appendChild(info);
      item.appendChild(actions);
      container.appendChild(item);
    }
  }

  async function handleSavePreset() {
    const nameInput = document.getElementById("presetNameInput");
    const descInput = document.getElementById("presetDescInput");
    const name = (nameInput.value || "").trim();
    const description = (descInput.value || "").trim();

    if (!name) {
      alert("저장할 시나리오(상태) 이름을 입력해 주세요.");
      nameInput.focus();
      return;
    }

    const newPreset = {
      name,
      description:
        description ||
        `${currentState.meta.currentAge}세~${currentState.meta.endAge}세 | ${new Date().toLocaleDateString("ko-KR")}`,
      updatedAt: new Date().toISOString(),
      state: deepClone(currentState),
    };

    const existingIdx = savedPresets.findIndex((p) => p.name === name);
    if (existingIdx >= 0) {
      savedPresets[existingIdx] = newPreset;
    } else {
      savedPresets.unshift(newPreset);
    }

    if (serverAvailable) {
      try {
        const res = await fetch("/api/presets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(newPreset),
        });
        if (res.ok) {
          const d = await res.json();
          if (d.presets) savedPresets = d.presets;
        }
      } catch (_) { }
    }

    saveToLocalStorageOnly();
    renderPresetList();
    nameInput.value = "";
    descInput.value = "";
    setSaveStatus(`'${name}' 상태 저장 완료`);
  }

  async function handleDeletePreset(name) {
    savedPresets = savedPresets.filter((p) => p.name !== name);
    if (serverAvailable) {
      try {
        const res = await fetch(
          `/api/presets?name=${encodeURIComponent(name)}`,
          { method: "DELETE" }
        );
        if (res.ok) {
          const d = await res.json();
          if (d.presets) savedPresets = d.presets;
        }
      } catch (_) { }
    }
    saveToLocalStorageOnly();
    renderPresetList();
    setSaveStatus(`'${name}' 삭제됨`);
  }

  // 기본 환경 및 세법 컨트롤 렌더링
  function renderGlobalConfig() {
    const container = document.getElementById("globalConfigContainer");
    if (!container) return;
    container.innerHTML = "";

    const meta = currentState.meta;
    const tax = currentState.taxConfig;

    container.appendChild(
      createSliderNumberRow({
        label: "현재 나이 (시뮬레이션 시작)",
        value: meta.currentAge,
        min: 25,
        max: 85,
        step: 1,
        unit: "세",
        onChange: (v) => {
          meta.currentAge = v;
          if (meta.endAge <= v) meta.endAge = v + 10;
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    container.appendChild(
      createSliderNumberRow({
        label: "시뮬레이션 종료 나이",
        value: meta.endAge,
        min: 65,
        max: 110,
        step: 1,
        unit: "세",
        onChange: (v) => {
          meta.endAge = Math.max(meta.currentAge + 1, v);
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    container.appendChild(
      createSliderNumberRow({
        label: "연평균 물가상승률 (인플레이션)",
        value: meta.inflationRate,
        min: 0.0,
        max: 8.0,
        step: 0.1,
        unit: "%",
        onChange: (v) => {
          meta.inflationRate = v;
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    // 세법·보험료율 기준 연도 선택 (taxrates.js)
    const TRr = window.SimulatorTaxRates;
    if (TRr) {
      const yrOpts = TRr.list().map((y) => ({
        value: String(y),
        label: `${y}년 기준${TRr.isPartial(y) ? " (일부 미확정)" : ""}${y === TRr.latest ? " · 최신" : ""}`,
      }));
      yrOpts.push({ value: "custom", label: "직접 입력 / 저장 당시 값 유지" });
      let yearSelectEl = null;
      let yearInfoEl = null;
      const yearRow = (
        createSelectRow({
          label: "보험료율 기준 연도",
          value: String(tax.rateYear),
          options: yrOpts,
          onChange: (v) => {
            window.SimulatorEngine.applyRateYear(tax, v);
            renderGlobalConfig();
            recalculateAndRender();
            scheduleAutoSave();
          },
        })
      );
      container.appendChild(yearRow);
      yearSelectEl = yearRow.querySelector("select");
      const info = document.createElement("div");
      info.className = "range-msg";
      info.style.color = "var(--text-muted)";
      info.textContent = tax.rateYear === "custom"
        ? "저장된 값을 그대로 사용 중입니다. 아래 값을 직접 고칠 수 있고, 연도를 고르면 해당 연도 값으로 채워집니다."
        : TRr.note(tax.rateYear);
      container.appendChild(info);
      yearInfoEl = info;
      // 기준값 만료 안내: 해가 바뀌었는데 기본값이 지난해 기준이거나, 오래 점검하지 않았을 때
      const st = TRr.staleness ? TRr.staleness(new Date()) : null;
      if (st && st.level !== "ok") {
        const w = document.createElement("div");
        w.className = "range-msg rate-stale";
        w.setAttribute("role", "status");
        w.style.color = st.level === "error" ? "var(--accent-rose)" : "var(--accent-amber)";
        w.textContent = "⚠️ 기준값 점검: " + st.messages.join(" ") + " 「법령·제도 기준」 페이지와 공식 발표로 확인하세요.";
        container.appendChild(w);
      }
      const rateRows = [
        ["건강보험료율 (직장·지역 공통)", "nhisRate", 5, 9, 0.01, "%"],
        ["장기요양보험료율 (건강보험료 대비)", "ltciRateOfNhis", 8, 18, 0.01, "%"],
        ["지역 재산 부과점수당 금액", "nhisPointValue", 150, 280, 0.1, "원"],
        ["국민연금 근로자 부담률", "npEmployeeRate", 3, 7, 0.05, "%"],
        ["국민연금 기준소득월액 상한 (월)", "npMonthlyCap", 4, 9, 0.01, "백만"],
      ];
      for (const [label, key, mn, mx, st, un] of rateRows) {
        container.appendChild(
          createSliderNumberRow({
            label,
            value: tax[key],
            min: mn,
            max: mx,
            step: st,
            unit: un,
            onChange: (v) => {
              tax[key] = v;
              tax.rateYear = "custom";
              if (yearSelectEl) yearSelectEl.value = "custom";
              if (yearInfoEl) yearInfoEl.textContent = "직접 수정한 값을 사용 중입니다. 연도를 다시 고르면 해당 연도 값으로 채워집니다.";
              recalculateAndRender();
              scheduleAutoSave();
            },
          })
        );
      }
    }

    container.appendChild(
      createSelectRow({
        label: "사적연금 연 1,500만원 초과 시 과세 방식",
        value: tax.privatePensionOver15MMode,
        options: [
          {
            value: "auto",
            label: "자동 비교 선택 (16.5% 분리과세 vs 종합과세 중 유리한 쪽)",
          },
          { value: "separate_165", label: "16.5% 분리과세로 고정" },
          { value: "comprehensive", label: "종합소득 합산과세로 고정" },
        ],
        onChange: (v) => {
          tax.privatePensionOver15MMode = v;
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    container.appendChild(
      createCheckboxRow({
        label: "배우자 인적공제(연 150만원) 적용",
        checked: tax.hasSpouseDeduction,
        onChange: (v) => {
          tax.hasSpouseDeduction = v;
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    container.appendChild(
      createCheckboxRow({
        label: "거주주택 보유 재산세를 월 발생비용에 반영",
        checked: tax.includePropertyTaxInCost,
        onChange: (v) => {
          tax.includePropertyTaxInCost = v;
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    container.appendChild(
      createCheckboxRow({
        label: "지역건보료 산정 시 사적연금(50%)도 포함 (현행은 공적연금만 부과)",
        checked: tax.includePrivatePensionInNHIS,
        onChange: (v) => {
          tax.includePrivatePensionInNHIS = v;
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );
  }

  // 계좌형 연금(퇴직DC, IRP, 연금저축, 개인연금)의 인출방식별 하위 컨트롤 추가 헬퍼
  function appendCifModeSelect(bodyEl, assetObj, onReRenderCard) {
    bodyEl.appendChild(
      createSelectRow({
        label: "인출 방식",
        value: assetObj.cifMode || "manual",
        options: [
          { value: "manual", label: "직접 설정 (고정) — 아래 인출 방식대로 수령" },
          { value: "auto", label: "목표 생활비 자동조절 — 부족분을 우선순위대로 채움" },
        ],
        onChange: (v) => {
          assetObj.cifMode = v;
          onReRenderCard();
          renderTargetPanel();
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );
    const isAuto = assetObj.cifMode === "auto";
    if (isAuto) {
      const note = document.createElement("div");
      note.className = "auto-note";
      note.textContent = currentState.target.enabled
        ? "🎯 자동조절 중: 개시 나이부터 목표 생활비 부족분만큼 우선순위에 따라 인출합니다. (개별 인출 설정은 무시됨)"
        : "⚠ 자동조절로 지정됐지만 🎯 목표 생활비가 꺼져 있어 아래 '직접 설정' 값이 적용됩니다.";
      bodyEl.appendChild(note);
    }
    return isAuto && currentState.target.enabled;
  }

  function appendWithdrawalSubControls(bodyEl, assetObj, onReRenderCard) {
    if (appendCifModeSelect(bodyEl, assetObj, onReRenderCard)) return;

    bodyEl.appendChild(
      createSelectRow({
        label: "연금 인출(수령) 방식",
        value: assetObj.withdrawalMode,
        options: [
          { value: "period", label: "기간 분할 수령 (지정 연수 동안 원리금 균등 인출)" },
          { value: "fixed", label: "월 정액 인출 (잔액 소진 시까지 매월 일정액)" },
          { value: "rate", label: "연 정률 인출 (매년 잔액의 일정 % 인출)" },
          { value: "income_only", label: "운용·배당수익만 인출 (원금 보존형)" },
        ],
        onChange: (v) => {
          assetObj.withdrawalMode = v;
          onReRenderCard();
          recalculateAndRender();
          scheduleAutoSave();
        },
      })
    );

    if (assetObj.withdrawalMode === "period") {
      bodyEl.appendChild(
        createSliderNumberRow({
          label: "수령 기간 (분할 지급 연수)",
          value: assetObj.payoutYears,
          min: 5,
          max: 45,
          step: 1,
          unit: "년",
          onChange: (v) => {
            assetObj.payoutYears = v;
            recalculateAndRender();
            scheduleAutoSave();
          },
        })
      );
    } else if (assetObj.withdrawalMode === "fixed") {
      bodyEl.appendChild(
        createSliderNumberRow({
          label: "희망 월 정액 인출액 (백만원)",
          value: assetObj.fixedMonthly,
          min: 0.1,
          max: 10.0,
          step: 0.05,
          unit: "백만",
          isMoney: true,
          onChange: (v) => {
            assetObj.fixedMonthly = v;
            recalculateAndRender();
            scheduleAutoSave();
          },
        })
      );
      bodyEl.appendChild(
        createCheckboxRow({
          label: "정액 인출액을 매년 물가상승률만큼 증액",
          checked: assetObj.inflateFixed,
          onChange: (v) => {
            assetObj.inflateFixed = v;
            recalculateAndRender();
            scheduleAutoSave();
          },
        })
      );
    } else if (assetObj.withdrawalMode === "rate") {
      bodyEl.appendChild(
        createSliderNumberRow({
          label: "연간 잔액 대비 인출 비율 (%)",
          value: assetObj.withdrawalRate,
          min: 1.0,
          max: 20.0,
          step: 0.2,
          unit: "%",
          onChange: (v) => {
            assetObj.withdrawalRate = v;
            recalculateAndRender();
            scheduleAutoSave();
          },
        })
      );
    }
  }

  // =========================================================================
  // 🎯 목표 생활비 패널 (자동조절 우선순위 + 최적 조합 추천)
  // =========================================================================

  let lastOptResult = null;
  let optRunning = false;

  // 목표 생활비 적용 시작 나이 변경 시 전체 연금 개시 나이 자동 동기화 (DOM 재생성 없이 In-place 업데이트)
  function syncPensionStartAgesWithTarget(targetAge) {
    const assets = currentState.assets;
    if (!assets) return;

    currentState.target.startAge = targetAge;
    if (assets.dcPension) assets.dcPension.startAge = targetAge;
    if (assets.irp) assets.irp.startAge = targetAge;
    if (assets.pensionSavings) assets.pensionSavings.startAge = targetAge;
    if (assets.privatePension) assets.privatePension.startAge = targetAge;
    if (assets.stockPortfolio) assets.stockPortfolio.startAge = targetAge;

    // 화면에 이미 렌더링된 모든 연동 개시나이 슬라이더를 DOM 파괴 없이 즉시 값만 갱신
    document.querySelectorAll('[data-sync-role="linked-start-age"]').forEach((rowEl) => {
      if (typeof rowEl._setValue === "function") {
        rowEl._setValue(targetAge);
      }
    });

    // 목표 생활비 패널의 우선순위 리스트 내 나이 텍스트도 In-place 갱신
    const LABELS = window.SimulatorEngine.AUTO_LABELS;
    document.querySelectorAll("[data-priority-txt-key]").forEach((spanEl) => {
      const k = spanEl.dataset.priorityTxtKey;
      const a = assets[k];
      if (a && LABELS[k]) {
        spanEl.textContent = `${LABELS[k]}${a.enabled ? "" : " (비활성)"} · ${a.startAge}세부터`;
      }
    });

    updateAssetBadges();
  }

  function renderTargetPanel() {
    const container = document.getElementById("targetConfigContainer");
    if (!container) return;
    container.innerHTML = "";
    const t = currentState.target;
    const assets = currentState.assets;
    const LABELS = window.SimulatorEngine.AUTO_LABELS;

    const onChangeRecalc = () => {
      recalculateAndRender();
      scheduleAutoSave();
    };

    container.appendChild(
      createCheckboxRow({
        label: "목표 생활비 자동조절 켜기 (부족분을 '자동조절' 자산에서 자동 인출)",
        checked: t.enabled,
        onChange: (v) => {
          t.enabled = v;
          renderTargetPanel();
          renderAssetCards();
          onChangeRecalc();
        },
      })
    );

    container.appendChild(
      createSliderNumberRow({
        label: "목표 월 현금흐름 (백만원/월)",
        value: t.netMonthly,
        min: 0.5,
        max: 20,
        step: 0.1,
        unit: "백만",
        isMoney: true,
        onChange: (v) => {
          t.netMonthly = v;
          onChangeRecalc();
        },
      })
    );

    container.appendChild(
      createSelectRow({
        label: "목표 기준",
        value: `${t.measure}|${t.basis}`,
        options: [
          { value: "net|real", label: "세후 실수령 · 현재가치(매년 물가만큼 증액)" },
          { value: "net|nominal", label: "세후 실수령 · 명목 고정액" },
          { value: "gross|real", label: "세전 총액 · 현재가치(매년 물가만큼 증액)" },
          { value: "gross|nominal", label: "세전 총액 · 명목 고정액" },
        ],
        onChange: (v) => {
          const [m, b] = v.split("|");
          t.measure = m;
          t.basis = b;
          onChangeRecalc();
        },
      })
    );

    container.appendChild(
      createSliderNumberRow({
        label: "목표 생활비 적용 시작 나이 (전체 연금 개시나이 자동 연동)",
        value: t.startAge,
        min: 45,
        max: 80,
        step: 1,
        unit: "세",
        syncRole: "linked-start-age",
        onChange: (v) => {
          t.startAge = v;
          syncPensionStartAgesWithTarget(v);
          onChangeRecalc();
        },
      })
    );

    // 생활비 곡선(지출 모델): 나이대별 생활비 비율 + 고령기 의료·돌봄비
    if (!t.spending) t.spending = { ...window.SimulatorEngine.createDefaultState().target.spending };
    const sp = t.spending;
    container.appendChild(
      createCheckboxRow({
        label: "생활비 곡선 사용 (나이대별 생활비 + 고령기 의료·돌봄비)",
        checked: sp.enabled,
        onChange: (v) => {
          sp.enabled = v;
          renderTargetPanel();
          onChangeRecalc();
        },
      })
    );
    if (sp.enabled) {
      const spSlider = (label, key, min, max, step, unit, extra = {}) =>
        container.appendChild(
          createSliderNumberRow({
            label, value: sp[key], min, max, step, unit, ...extra,
            onChange: (v) => { sp[key] = v; updateSpendingPreview(); onChangeRecalc(); },
          })
        );
      spSlider("생활비 활동기 종료 나이 (이후 생활비 감소)", "activeUntilAge", 60, 90, 1, "세");
      spSlider("생활비 중간기 종료 나이", "midUntilAge", 65, 100, 1, "세");
      spSlider("생활비 중간기 비율 (활동기 대비 %)", "midRatio", 40, 120, 1, "%");
      spSlider("생활비 후기 비율 (활동기 대비 %)", "lateRatio", 40, 120, 1, "%");
      spSlider("의료·돌봄비 시작 나이", "healthStartAge", 60, 95, 1, "세");
      spSlider("의료·돌봄비 월 금액 (백만원, 시작 시점 현재가치)", "healthMonthly", 0, 10, 0.05, "백만", { isMoney: true });
      spSlider("의료·돌봄비 추가 상승률 (일반 물가 대비 %/년)", "healthExtraGrowth", 0, 6, 0.1, "%");
      const prev = document.createElement("div");
      prev.id = "spendingPreview";
      prev.style.cssText = "padding: 8px 10px; background: rgba(250, 204, 21, 0.08); border: 1px solid rgba(250, 204, 21, 0.3); border-radius: 6px; font-size: 13px; line-height: 1.6; color: #fde68a;";
      container.appendChild(prev);
      var updateSpendingPreview = () => {
        const E = window.SimulatorEngine;
        const ages = [t.startAge, 70, 75, 80, 85, 90].filter((v, i, arr) => v >= t.startAge && arr.indexOf(v) === i).sort((x, y) => x - y);
        prev.innerHTML = "📉 연령별 목표 월 현금흐름(현재가치): " + ages.map((ag) => `<b>${ag}세</b> ${fmtKoreanMoneyHint(E.spendingReal(t, ag))}`).join(" · ") +
          "<br/>기본 생활비는 위 '목표 월 현금흐름'이며, 목표 생활비 자동조절을 켜야 부족분이 계산됩니다.";
      };
      updateSpendingPreview();
    }

    // 자동조절 자산 및 인출 우선순위
    const prTitle = document.createElement("div");
    prTitle.className = "control-label-line";
    prTitle.innerHTML =
      "<span>자동조절 인출 우선순위 (체크 = 자동조절, 해제 = 직접 설정 고정)</span>";
    container.appendChild(prTitle);

    const list = document.createElement("div");
    list.style.display = "flex";
    list.style.flexDirection = "column";
    list.style.gap = "4px";

    t.priorityOrder.forEach((key, idx) => {
      const a = assets[key];
      const isAuto = a.cifMode === "auto";
      const row = document.createElement("div");
      row.className = `priority-item ${isAuto && a.enabled ? "" : "is-manual"}`;

      const rank = document.createElement("span");
      rank.className = "priority-rank";
      rank.textContent = String(idx + 1);

      const lbl = document.createElement("label");
      lbl.style.display = "flex";
      lbl.style.alignItems = "center";
      lbl.style.gap = "6px";
      lbl.style.cursor = "pointer";
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = isAuto;
      chk.disabled = !a.enabled;
      chk.addEventListener("change", () => {
        a.cifMode = chk.checked ? "auto" : "manual";
        renderTargetPanel();
        renderAssetCards();
        onChangeRecalc();
      });
      const txt = document.createElement("span");
      txt.dataset.priorityTxtKey = key;
      txt.textContent = `${LABELS[key]}${a.enabled ? "" : " (비활성)"} · ${a.startAge}세부터`;
      lbl.appendChild(chk);
      lbl.appendChild(txt);

      const up = document.createElement("button");
      up.className = "mini-btn";
      up.textContent = "▲";
      up.disabled = idx === 0;
      up.addEventListener("click", () => {
        const arr = t.priorityOrder;
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
        renderTargetPanel();
        onChangeRecalc();
      });
      const down = document.createElement("button");
      down.className = "mini-btn";
      down.textContent = "▼";
      down.disabled = idx === t.priorityOrder.length - 1;
      down.addEventListener("click", () => {
        const arr = t.priorityOrder;
        [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
        renderTargetPanel();
        onChangeRecalc();
      });

      row.appendChild(rank);
      row.appendChild(lbl);
      row.appendChild(up);
      row.appendChild(down);
      list.appendChild(row);
    });
    container.appendChild(list);

    const hint = document.createElement("div");
    hint.className = "control-hint";
    hint.style.fontWeight = "500";
    hint.style.color = "var(--text-muted)";
    hint.textContent =
      "국민연금·주택연금·'고정' 자산을 먼저 반영한 뒤, 목표에 모자라는 금액(세금·건보료 증가분 포함)을 1순위부터 꺼내 씁니다. 잔고가 바닥나면 다음 순위로 넘어갑니다.";
    container.appendChild(hint);

    // 최적 조합 추천
    container.appendChild(
      createSelectRow({
        label: "추천 기준 (종료 나이 시점 잔여재산 최대화)",
        value: t.objective,
        options: [
          { value: "netWorth", label: "금융자산 + 주택 순자산(시세 − 주택연금 대출잔액)" },
          { value: "financial", label: "금융자산만" },
        ],
        onChange: (v) => {
          t.objective = v;
          scheduleAutoSave();
        },
      })
    );

    let keepManual = false;
    container.appendChild(
      createCheckboxRow({
        label: "추천 시 '고정'으로 둔 자산은 그대로 유지",
        checked: keepManual,
        onChange: (v) => {
          keepManual = v;
        },
      })
    );

    const btn = document.createElement("button");
    btn.className = "btn btn-primary";
    btn.style.justifyContent = "center";
    btn.textContent = optRunning ? "⏳ 계산 중..." : "🔍 연금 수령 순서·시기 추천 실행";
    btn.disabled = optRunning;
    container.appendChild(btn);

    const resultBox = document.createElement("div");
    resultBox.className = "opt-result";
    container.appendChild(resultBox);
    if (lastOptResult) renderOptResult(resultBox, lastOptResult);

    btn.addEventListener("click", async () => {
      if (optRunning) return;
      optRunning = true;
      btn.disabled = true;
      btn.textContent = "⏳ 계산 중... 0%";
      try {
        const res = await window.SimulatorEngine.optimizeCombination(currentState, {
          keepManual,
          onProgress: (round, pct, n) => {
            btn.textContent = `⏳ 계산 중... ${round + 1}회차 ${pct}% (${n}개 조합)`;
          },
        });
        lastOptResult = res;
      } catch (err) {
        alert(err.message);
      } finally {
        optRunning = false;
        renderTargetPanel();
      }
    });
  }

  function describeCombo(it) {
    const np = it.npAge === null ? "" : `국민연금 ${it.npAge}세`;
    const rm =
      it.rm === null ? "" : it.rm < 0 ? "주택연금 미가입" : `주택연금 ${it.rm}세`;
    return [it.orderLabel, np, rm].filter(Boolean).join(" | ");
  }

  function renderOptResult(box, res) {
    box.innerHTML = "";
    const head = document.createElement("div");
    head.style.fontSize = "11.5px";
    head.style.color = "var(--text-secondary)";
    const gain = res.best.wealth - res.baseline.wealth;
    head.innerHTML = `총 <b>${res.evaluated}</b>개 조합 계산 · 잔여재산은 종료 나이 시점 <b>명목</b>값<br/>현재 설정(자동조절 적용) 대비 <b style="color:#10b981">${gain >= 0 ? "+" : ""}${fmtKoreanMoneyHint(gain)}</b>`;
    box.appendChild(head);

    // 추천이 현재 설정보다 나은 이유(항목별 차이)
    const I = window.SimulatorEngine._internal;
    if (res.best !== res.baseline && I && I.explainCombo) {
      const why = document.createElement("div");
      why.className = "opt-why";
      const items = I.explainCombo(res.best, res.baseline).filter((x) => Math.abs(x.delta) > (x.key === "shortfall" ? 0 : 0.05));
      why.innerHTML = `<b>⭐ 추천과 현재 설정의 차이</b> <span style="color:#94a3b8">(세금·보험료가 늘어도 잔여재산이 더 크면 추천됩니다)</span><br/>` + (items.length
        ? items.map((x) => {
            const good = x.delta >= 0;
            const txt = x.key === "shortfall" ? (good ? `${Math.abs(x.delta)}년 감소` : `${Math.abs(x.delta)}년 증가`)
              : x.key === "wealth" ? `${good ? "+" : "−"}${fmtKoreanMoneyHint(Math.abs(x.delta))}`
              : good ? `${fmtKoreanMoneyHint(Math.abs(x.delta))} 절감` : `${fmtKoreanMoneyHint(Math.abs(x.delta))} 증가`;
            return `${x.label}: <b style="color:${good ? "var(--accent-emerald)" : "var(--accent-rose)"}">${txt}</b>`;
          }).join("<br/>")
        : "현재 설정과 거의 같은 결과입니다.");
      box.appendChild(why);
    } else if (res.best === res.baseline) {
      const same = document.createElement("div");
      same.className = "opt-why";
      same.innerHTML = "<b>현재 설정이 이미 가장 좋은 조합입니다.</b> 다른 순서로 바꿔도 잔여재산이 늘지 않았습니다.";
      box.appendChild(same);
    }

    // 추천 상위 5개 + (순위 밖이면) 현재 설정
    const ordered = res.top.slice(0, 5);
    if (!ordered.includes(res.baseline)) ordered.push(res.baseline);

    ordered.forEach((it, i) => {
      const row = document.createElement("div");
      row.className = `opt-row ${it === res.best ? "best" : ""}`;
      const info = document.createElement("div");
      const tag = it === res.best ? "⭐ 추천" : it === res.baseline ? "현재 설정" : `${i + 1}위`;
      const sf =
        it.shortfallYears > 0
          ? `<span style="color:#f43f5e">목표 미달 ${it.shortfallYears}년 (${it.firstShortfallAge}세~)</span>`
          : `<span style="color:#10b981">목표 전 기간 충족</span>`;
      const tl = (it.timeline || []).slice(0, 5).map((g) => `${g.from === g.to ? g.from : g.from + "~" + g.to}세 ${g.sources.join("+")}`).join(" → ");
      info.innerHTML = `<b>${tag}</b> · 잔여 ${fmtKoreanMoneyHint(it.wealth)} · ${sf}<br/><span style="color:#94a3b8">${describeCombo(it)}</span><br/><span style="color:#94a3b8">평생 세금 ${fmtKoreanMoneyHint(it.totalTax)} · 건강보험료 ${fmtKoreanMoneyHint(it.totalNhis)}</span>${tl ? `<br/><span style="color:#7dd3fc">인출 흐름: ${tl}</span>` : ""}`;
      const apply = document.createElement("button");
      apply.className = "mini-btn";
      apply.textContent = "적용";
      apply.addEventListener("click", () => applyCombo(it, res.keys));
      row.appendChild(info);
      row.appendChild(apply);
      box.appendChild(row);
    });
  }

  function applyCombo(it, keys) {
    const st = currentState;
    st.target.enabled = true;
    for (const k of keys) st.assets[k].cifMode = "auto";
    st.target.priorityOrder = window.SimulatorEngine.normalizeOrder(it.order);
    if (it.npAge !== null) st.assets.nationalPension.startAge = it.npAge;
    if (it.rm !== null) {
      if (it.rm < 0) st.assets.housing.useReverseMortgage = false;
      else {
        st.assets.housing.useReverseMortgage = true;
        st.assets.housing.rmStartAge = it.rm;
      }
    }
    rebuildAllControls();
    recalculateAndRender();
    scheduleAutoSave();
    setSaveStatus("추천 조합 적용됨");
  }

  // 7대 자산 카드 전체 생성
  function renderAssetCards() {
    const container = document.getElementById("assetCardsContainer");
    if (!container) return;
    container.innerHTML = "";

    const assets = currentState.assets;

    const cardDefs = [
      {
        key: "earnedIncome",
        title: "0. 근로소득 (은퇴 전·재취업 급여)",
        color: ASSET_COLORS.salary,
        badgeFn: (a) =>
          `${a.startAge}세부터 ${a.workYears}년 동안 · 월 ${fmtKoreanMoneyHint(a.monthlyGrossSalary)}(세전)${Array.isArray(a.phases) && a.phases.length ? ` · 추가 구간 ${a.phases.length}개` : ""}`,
        buildBody: (body, a, rerender) => {
          const infoBox = document.createElement("div");
          infoBox.style.cssText =
            "margin-top: 6px; padding: 8px 10px; background: rgba(20, 184, 166, 0.08); border: 1px solid rgba(20, 184, 166, 0.3); border-radius: 6px; font-size: 13px; line-height: 1.5; color: #cbd5e1;";
          const updateSalaryInfoBox = () => {
            const gross = Number(a.monthlyGrossSalary) || 0;
            const salCalc = window.SimulatorEngine.calcEarnedIncomeMonthly
              ? window.SimulatorEngine.calcEarnedIncomeMonthly(gross, 1.5, currentState.taxConfig)
              : { netMonthly: gross * 0.82, fourMajorTotal: gross * 0.09, taxMonthly: gross * 0.09 };
            infoBox.innerHTML = `
              <div style="font-weight: 700; color: #5eead4; margin-bottom: 2px;">💡 급여 실수령액 및 공제 자동계산</div>
              <div>• 세전 월급: <b>${fmtKoreanMoneyHint(gross)}</b></div>
              <div>• 4대보험(근로자분): <b style="color: #fda4af;">-${fmtKoreanMoneyHint(salCalc.fourMajorTotal)}</b></div>
              <div>• 소득세/지방세: <b style="color: #fda4af;">-${fmtKoreanMoneyHint(salCalc.taxMonthly)}</b></div>
              <div style="margin-top: 2px; padding-top: 2px; border-top: 1px dashed rgba(20, 184, 166, 0.3); font-weight: 800; color: #38bdf8;">
                • 월 세후 실수령: ${fmtKoreanMoneyHint(salCalc.netMonthly)} / 월
              </div>
              <div style="font-size: 12px; color: #94a3b8; margin-top: 2px;">
                * 근로 기간에는 직장 4대보험이 적용되어 지역건보료가 부과되지 않습니다.
              </div>
            `;
          };

          body.appendChild(
            createSliderNumberRow({
              label: "근로 시작 나이 (현재 연령 기준)",
              value: a.startAge,
              min: 20,
              max: 75,
              step: 1,
              unit: "세",
              onChange: (v) => {
                a.startAge = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "근로 기간 (몇 년 동안)",
              value: a.workYears,
              min: 1,
              max: 30,
              step: 1,
              unit: "년",
              onChange: (v) => {
                a.workYears = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "세전 월 급여 (백만원)",
              value: a.monthlyGrossSalary,
              min: 0.5,
              max: 30.0,
              step: 0.1,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.monthlyGrossSalary = v;
                updateSalaryInfoBox();
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          updateSalaryInfoBox();
          body.appendChild(infoBox);

          // ---- 추가 근로 구간(재취업 단계·소득 감소·쉬는 기간·겹치는 부업) ----
          if (!Array.isArray(a.phases)) a.phases = [];
          const phBox = document.createElement("div");
          phBox.className = "ph-box";
          const phTitle = document.createElement("div");
          phTitle.className = "ph-title";
          phTitle.textContent = "➕ 추가 근로 구간 (재취업 단계·소득 감소·부업)";
          const phHelp = document.createElement("div");
          phHelp.className = "ph-help";
          phHelp.textContent = "위 기본 구간 외에 구간을 더해 단계별로 소득이 달라지는 경우를 표현합니다. 구간 사이를 비우면 쉬는 기간이 되고, 같은 나이에 겹치면 월 급여를 더합니다. 연 증감률은 구간 시작 나이부터 매년 적용됩니다(최대 10개).";
          const phList = document.createElement("div");
          phList.className = "ph-list";
          const phNote = document.createElement("div");
          phNote.className = "ph-note";
          const phAdd = document.createElement("button");
          phAdd.type = "button";
          phAdd.className = "btn ph-add";
          phAdd.textContent = "＋ 구간 추가";

          const refreshNote = () => {
            const np = currentState.assets.nationalPension;
            const segs = window.SimulatorEngine._internal && window.SimulatorEngine._internal.earnedSegments ? window.SimulatorEngine._internal.earnedSegments(a) : [];
            const earlyNp = np && np.enabled && Number(np.startAge) < 65;
            const overlaps = earlyNp && segs.some((sg) => sg.monthly > 0 && sg.startAge + sg.years > Number(np.startAge));
            phNote.textContent = overlaps
              ? "⚠️ 국민연금을 " + np.startAge + "세에 조기 수령하는데 그 이후에도 근로 구간이 있습니다. 조기 수령 중 소득이 일정 금액(매년 고시)을 넘으면 연금이 감액되거나 정지될 수 있습니다. 국민연금 카드의 '조기 수령 중 소득 감액' 옵션을 켜면 보수적으로(기준 초과 달은 연금 0) 반영할 수 있습니다."
              : "";
            phNote.style.display = overlaps ? "" : "none";
          };
          const onPhChange = () => {
            updateAssetBadges();
            refreshNote();
            recalculateAndRender();
            scheduleAutoSave();
          };
          const numInput = (label, val, min, max, step, onInput) => {
            const wrap = document.createElement("label");
            wrap.className = "ph-field";
            const sp = document.createElement("span");
            sp.textContent = label;
            const inp = document.createElement("input");
            inp.type = "number";
            inp.className = "num-input";
            inp.min = String(min); inp.max = String(max); inp.step = String(step);
            inp.value = String(val);
            inp.addEventListener("input", () => {
              const v = Number(inp.value);
              if (Number.isFinite(v)) onInput(Math.max(min, Math.min(max, v)));
            });
            wrap.appendChild(sp); wrap.appendChild(inp);
            return wrap;
          };
          const renderPhases = () => {
            phList.textContent = "";
            a.phases.forEach((p, i) => {
              const row = document.createElement("div");
              row.className = "ph-row";
              row.appendChild(numInput("시작 나이", p.startAge, 20, 100, 1, (v) => { p.startAge = Math.round(v); onPhChange(); }));
              row.appendChild(numInput("기간(년)", p.years, 1, 40, 1, (v) => { p.years = Math.round(v); onPhChange(); }));
              row.appendChild(numInput("세전 월급(백만원)", p.monthlyGross, 0, 30, 0.1, (v) => { p.monthlyGross = v; onPhChange(); }));
              row.appendChild(numInput("연 증감률(%)", p.change, -20, 20, 0.5, (v) => { p.change = v; onPhChange(); }));
              const del = document.createElement("button");
              del.type = "button";
              del.className = "btn ph-del";
              del.textContent = "삭제";
              del.setAttribute("aria-label", (i + 1) + "번째 구간 삭제");
              del.addEventListener("click", () => { a.phases.splice(i, 1); renderPhases(); onPhChange(); });
              row.appendChild(del);
              phList.appendChild(row);
            });
            phAdd.disabled = a.phases.length >= 10;
          };
          phAdd.addEventListener("click", () => {
            if (a.phases.length >= 10) return;
            const last = a.phases[a.phases.length - 1];
            const start = last ? Number(last.startAge) + Number(last.years) : Number(a.startAge) + Number(a.workYears);
            a.phases.push({ startAge: Math.min(100, start), years: 2, monthlyGross: 2.0, change: 0 });
            renderPhases();
            onPhChange();
          });
          phBox.appendChild(phTitle);
          phBox.appendChild(phHelp);
          phBox.appendChild(phList);
          phBox.appendChild(phAdd);
          phBox.appendChild(phNote);
          body.appendChild(phBox);
          renderPhases();
          refreshNote();
        },
      },
      {
        key: "nationalPension",
        title: "1. 국민연금 (공적연금)",
        color: ASSET_COLORS.np,
        badgeFn: (a) => `${a.startAge}세 개시 · 월 ${fmtKoreanMoneyHint(a.monthlyAmountAtStart)}`,
        buildBody: (body, a, rerender) => {
          body.appendChild(
            createSliderNumberRow({
              label: "수령 개시 나이 (조기 60~64세 / 기본 65세 / 연기 66~70세)",
              value: a.startAge,
              min: 60,
              max: 70,
              step: 1,
              unit: "세",
              onChange: (v) => {
                a.startAge = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "기준 개시시점 예상 월 수령액 (현재가치 백만원)",
              value: a.monthlyAmountAtStart,
              min: 0.1,
              max: 4.5,
              step: 0.05,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.monthlyAmountAtStart = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createCheckboxRow({
              label: "65세 대비 조기감액(-6%/년)·연기증액(+7.2%/년) 자동 반영",
              checked: a.applyDeferralRule,
              onChange: (v) => {
                a.applyDeferralRule = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createCheckboxRow({
              label: "매년 물가상승률 연동 인상 적용",
              checked: a.linkToInflation,
              onChange: (v) => {
                a.linkToInflation = v;
                rerender();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          if (!a.linkToInflation) {
            body.appendChild(
              createSliderNumberRow({
                label: "연평균 연금액 인상률 직접 지정 (%)",
                value: a.customGrowthRate,
                min: 0.0,
                max: 6.0,
                step: 0.1,
                unit: "%",
                onChange: (v) => {
                  a.customGrowthRate = v;
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
          }
          body.appendChild(
            createSliderNumberRow({
              label: "과세대상 연금소득 비중 (2002년 이후 납입분 비율)",
              value: a.taxableRatio,
              min: 0,
              max: 100,
              step: 5,
              unit: "%",
              onChange: (v) => {
                a.taxableRatio = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          // 조기 수령 중 소득 감액(단순화): 근로소득이 기준을 넘는 달은 국민연금 지급 정지
          const early = Number(a.startAge) < Number(a.baseAge || 65);
          if (early) {
            const eb = document.createElement("div");
            eb.className = "ph-box";
            const lab = document.createElement("label");
            lab.className = "ev-fixed";
            const chk = document.createElement("input");
            chk.type = "checkbox"; chk.checked = !!a.earlyIncomeStop;
            chk.addEventListener("change", () => { a.earlyIncomeStop = chk.checked; rerender(); recalculateAndRender(); scheduleAutoSave(); });
            lab.appendChild(chk);
            lab.appendChild(document.createTextNode(" 조기 수령 중 근로소득이 기준을 넘으면 국민연금 지급 정지로 계산"));
            eb.appendChild(lab);
            if (a.earlyIncomeStop) {
              eb.appendChild(createSliderNumberRow({
                label: "소득 기준 월 금액 (백만원, 기본 = 2026년 A값 약 319만원)",
                value: a.earlyIncomeLimit === undefined ? 3.193511 : a.earlyIncomeLimit,
                min: 1, max: 8, step: 0.05, unit: "백만", isMoney: true,
                onChange: (v) => { a.earlyIncomeLimit = v; recalculateAndRender(); scheduleAutoSave(); },
              }));
            }
            const hp = document.createElement("div");
            hp.className = "ph-help";
            hp.textContent = "조기노령연금은 소득 있는 업무에 종사하는 동안 소득이 일정 금액(A값 등)을 넘으면 연금이 감액되거나 정지될 수 있고, 기준은 개정이 잦습니다. 이 옵션은 세전 월 근로소득이 기준을 넘는 달에 연금을 0으로 보는 보수적 단순화이며, 기본은 꺼짐입니다. 정확한 기준은 국민연금공단(1355)에서 확인하세요.";
            eb.appendChild(hp);
            body.appendChild(eb);
          }
        },
      },
      {
        key: "dcPension",
        title: "2. 퇴직연금 DC",
        color: ASSET_COLORS.dc,
        badgeFn: (a) =>
          `현재 ${fmtKoreanMoneyHint(a.currentBalance)} · ${a.startAge}세 개시`,
        buildBody: (body, a, rerender) => {
          body.appendChild(
            createSliderNumberRow({
              label: "현재 DC 계좌 평가액 (백만원)",
              value: a.currentBalance,
              min: 0,
              max: 1500,
              step: 5,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.currentBalance = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          // 포트폴리오 가중 총 수익률 안내 박스 (In-place 갱신용)
          const dcSummaryBox = document.createElement("div");
          dcSummaryBox.style.cssText = "margin: 4px 0 8px 0; padding: 6px 10px; background: rgba(6, 182, 212, 0.08); border: 1px solid rgba(6, 182, 212, 0.25); border-radius: 6px; font-size: 12.5px; color: #a5f3fc;";
          const updateWeightedSummary = () => {
            const gRatioVal = a.growthRatio !== undefined ? a.growthRatio : 60;
            const dRatioVal = 100 - gRatioVal;
            const gRateVal = a.growthReturnRate !== undefined ? a.growthReturnRate : 5.0;
            const dRateVal = a.dividendReturnRate !== undefined ? a.dividendReturnRate : 3.5;
            a.returnRate = Number(((gRatioVal / 100.0) * gRateVal).toFixed(2));
            a.dividendRate = Number(((dRatioVal / 100.0) * dRateVal).toFixed(2));
            const totRet = ((gRatioVal * gRateVal + dRatioVal * dRateVal) / 100).toFixed(2);
            dcSummaryBox.innerHTML = `📊 포트폴리오 가중 총 운용수익률: <b>연 ${totRet}%</b> (성장 ${gRatioVal}% × ${gRateVal}% + 배당 ${dRatioVal}% × ${dRateVal}%)`;
          };

          // 성장형 vs 배당형 비중 및 수익률 슬라이더
          const growthSliderRow = createSliderNumberRow({
            label: `성장형 비중 (%) [배당형 비중은 자동 ${100 - (a.growthRatio !== undefined ? a.growthRatio : 60)}%]`,
            value: a.growthRatio !== undefined ? a.growthRatio : 60,
            min: 0,
            max: 100,
            step: 5,
            unit: "%",
            onChange: (v) => {
              a.growthRatio = v;
              a.dividendRatio = 100 - v;
              growthSliderRow._setTitle(`성장형 비중 (%) [배당형 비중은 자동 ${100 - v}%]`);
              updateWeightedSummary();
              recalculateAndRender();
              scheduleAutoSave();
            },
          });
          body.appendChild(growthSliderRow);

          body.appendChild(
            createSliderNumberRow({
              label: "성장형 자본운용수익률 (%)",
              value: a.growthReturnRate !== undefined ? a.growthReturnRate : 5.0,
              min: 0.0,
              max: 15.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.growthReturnRate = v;
                updateWeightedSummary();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "배당형 배당/이자수익률 (%)",
              value: a.dividendReturnRate !== undefined ? a.dividendReturnRate : 3.5,
              min: 0.0,
              max: 10.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.dividendReturnRate = v;
                updateWeightedSummary();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          updateWeightedSummary();
          body.appendChild(dcSummaryBox);
          body.appendChild(
            createSliderNumberRow({
              label: "연금 개시 나이 (목표 생활비 시작나이 자동 연동)",
              value: a.startAge,
              min: 55,
              max: 80,
              step: 1,
              unit: "세",
              syncRole: "linked-start-age",
              onChange: (v) => {
                a.startAge = v;
                syncPensionStartAgesWithTarget(v);
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          appendWithdrawalSubControls(body, a, rerender);

          body.appendChild(
            createSliderNumberRow({
              label: "이연퇴직소득(퇴직금 원금) 비중 (1,500만원 한도 제외분)",
              value: a.severancePrincipalRatio,
              min: 0,
              max: 100,
              step: 5,
              unit: "%",
              onChange: (v) => {
                a.severancePrincipalRatio = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "퇴직소득세 원 실효세율 (연금수령 시 30~40% 감면 적용)",
              value: a.effectiveSeveranceTaxRate,
              min: 1.0,
              max: 20.0,
              step: 0.5,
              unit: "%",
              onChange: (v) => {
                a.effectiveSeveranceTaxRate = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
        },
      },
      {
        key: "irp",
        title: "3. IRP (개인형 퇴직연금)",
        color: ASSET_COLORS.irp,
        badgeFn: (a) =>
          `현재 ${fmtKoreanMoneyHint(a.currentBalance)} · ${a.startAge}세 개시`,
        buildBody: (body, a, rerender) => {
          body.appendChild(
            createSliderNumberRow({
              label: "현재 IRP 평가액 (백만원)",
              value: a.currentBalance,
              min: 0,
              max: 1000,
              step: 5,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.currentBalance = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          // 포트폴리오 가중 총 수익률 안내 박스 (In-place 갱신용)
          const dcSummaryBox = document.createElement("div");
          dcSummaryBox.style.cssText = "margin: 4px 0 8px 0; padding: 6px 10px; background: rgba(6, 182, 212, 0.08); border: 1px solid rgba(6, 182, 212, 0.25); border-radius: 6px; font-size: 12.5px; color: #a5f3fc;";
          const updateWeightedSummary = () => {
            const gRatioVal = a.growthRatio !== undefined ? a.growthRatio : 60;
            const dRatioVal = 100 - gRatioVal;
            const gRateVal = a.growthReturnRate !== undefined ? a.growthReturnRate : 5.0;
            const dRateVal = a.dividendReturnRate !== undefined ? a.dividendReturnRate : 3.5;
            a.returnRate = Number(((gRatioVal / 100.0) * gRateVal).toFixed(2));
            a.dividendRate = Number(((dRatioVal / 100.0) * dRateVal).toFixed(2));
            const totRet = ((gRatioVal * gRateVal + dRatioVal * dRateVal) / 100).toFixed(2);
            dcSummaryBox.innerHTML = `📊 포트폴리오 가중 총 운용수익률: <b>연 ${totRet}%</b> (성장 ${gRatioVal}% × ${gRateVal}% + 배당 ${dRatioVal}% × ${dRateVal}%)`;
          };

          // 성장형 vs 배당형 비중 및 수익률 슬라이더
          const growthSliderRow = createSliderNumberRow({
            label: `성장형 비중 (%) [배당형 비중은 자동 ${100 - (a.growthRatio !== undefined ? a.growthRatio : 60)}%]`,
            value: a.growthRatio !== undefined ? a.growthRatio : 60,
            min: 0,
            max: 100,
            step: 5,
            unit: "%",
            onChange: (v) => {
              a.growthRatio = v;
              a.dividendRatio = 100 - v;
              growthSliderRow._setTitle(`성장형 비중 (%) [배당형 비중은 자동 ${100 - v}%]`);
              updateWeightedSummary();
              recalculateAndRender();
              scheduleAutoSave();
            },
          });
          body.appendChild(growthSliderRow);

          body.appendChild(
            createSliderNumberRow({
              label: "성장형 자본운용수익률 (%)",
              value: a.growthReturnRate !== undefined ? a.growthReturnRate : 5.0,
              min: 0.0,
              max: 15.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.growthReturnRate = v;
                updateWeightedSummary();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "배당형 배당/이자수익률 (%)",
              value: a.dividendReturnRate !== undefined ? a.dividendReturnRate : 3.5,
              min: 0.0,
              max: 10.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.dividendReturnRate = v;
                updateWeightedSummary();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          updateWeightedSummary();
          body.appendChild(dcSummaryBox);
          body.appendChild(
            createSliderNumberRow({
              label: "연금 개시 나이 (목표 생활비 시작나이 자동 연동)",
              value: a.startAge,
              min: 55,
              max: 80,
              step: 1,
              unit: "세",
              syncRole: "linked-start-age",
              onChange: (v) => {
                a.startAge = v;
                syncPensionStartAgesWithTarget(v);
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          appendWithdrawalSubControls(body, a, rerender);

          // 연금저축 + IRP 합산 연간 1,500만원 절세 한도 설정
          body.appendChild(
            createCheckboxRow({
              label: "연금저축+IRP 합산 연 1,500만원(월 125만원) 절세 한도 내로 수령 제한",
              checked: a.capAnnualLimit !== undefined ? a.capAnnualLimit : true,
              onChange: (v) => {
                a.capAnnualLimit = v;
                if (currentState.assets.pensionSavings) {
                  currentState.assets.pensionSavings.capAnnualLimit = v;
                }
                renderAssetCards();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          if (a.capAnnualLimit !== false) {
            const irpSharedBox = document.createElement("div");
            irpSharedBox.style.cssText = "margin: 4px 0 8px 0; padding: 6px 10px; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 6px; font-size: 12.5px; color: #a7f3d0; line-height: 1.4;";
            irpSharedBox.innerHTML = "💡 <b>사적연금 합산 절세 한도</b>: 소득세법에 따라 <b>연금저축과 IRP 수령액의 합산</b>이 연 1,500만원(월 125만원) 이하로 자동 안분·제한되어 저율(3.3~5.5%) 분리과세가 유지됩니다.";
            body.appendChild(irpSharedBox);
          }
          body.appendChild(
            createSliderNumberRow({
              label: "이연퇴직소득(퇴직금 원금) 비중 (1,500만원 한도 제외분)",
              value: a.severancePrincipalRatio,
              min: 0,
              max: 100,
              step: 5,
              unit: "%",
              onChange: (v) => {
                a.severancePrincipalRatio = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
        },
      },
      {
        key: "pensionSavings",
        title: "4. 연금저축 (펀드/신탁/보험)",
        color: ASSET_COLORS.ps,
        badgeFn: (a) =>
          `현재 ${fmtKoreanMoneyHint(a.currentBalance)} · ${a.startAge}세 개시`,
        buildBody: (body, a, rerender) => {
          body.appendChild(
            createSliderNumberRow({
              label: "현재 연금저축 평가액 (백만원)",
              value: a.currentBalance,
              min: 0,
              max: 1000,
              step: 5,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.currentBalance = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          // 포트폴리오 가중 총 수익률 안내 박스 (In-place 갱신용)
          const psSummaryBox = document.createElement("div");
          psSummaryBox.style.cssText = "margin: 4px 0 8px 0; padding: 6px 10px; background: rgba(139, 92, 246, 0.08); border: 1px solid rgba(139, 92, 246, 0.25); border-radius: 6px; font-size: 12.5px; color: #ddd6fe;";
          const updatePsSummary = () => {
            const gRatioVal = a.growthRatio !== undefined ? a.growthRatio : 60;
            const dRatioVal = 100 - gRatioVal;
            const gRateVal = a.growthReturnRate !== undefined ? a.growthReturnRate : 5.0;
            const dRateVal = a.dividendReturnRate !== undefined ? a.dividendReturnRate : 3.5;
            a.returnRate = Number(((gRatioVal / 100.0) * gRateVal).toFixed(2));
            a.dividendRate = Number(((dRatioVal / 100.0) * dRateVal).toFixed(2));
            const totRet = ((gRatioVal * gRateVal + dRatioVal * dRateVal) / 100).toFixed(2);
            psSummaryBox.innerHTML = `📊 포트폴리오 가중 총 운용수익률: <b>연 ${totRet}%</b> (성장 ${gRatioVal}% × ${gRateVal}% + 배당 ${dRatioVal}% × ${dRateVal}%)`;
          };

          // 성장형 vs 배당형 비중 및 수익률 슬라이더
          const psGrowthRow = createSliderNumberRow({
            label: `성장형 비중 (%) [배당형 비중은 자동 ${100 - (a.growthRatio !== undefined ? a.growthRatio : 60)}%]`,
            value: a.growthRatio !== undefined ? a.growthRatio : 60,
            min: 0,
            max: 100,
            step: 5,
            unit: "%",
            onChange: (v) => {
              a.growthRatio = v;
              a.dividendRatio = 100 - v;
              psGrowthRow._setTitle(`성장형 비중 (%) [배당형 비중은 자동 ${100 - v}%]`);
              updatePsSummary();
              recalculateAndRender();
              scheduleAutoSave();
            },
          });
          body.appendChild(psGrowthRow);

          body.appendChild(
            createSliderNumberRow({
              label: "성장형 자본운용수익률 (%)",
              value: a.growthReturnRate !== undefined ? a.growthReturnRate : 5.0,
              min: 0.0,
              max: 15.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.growthReturnRate = v;
                updatePsSummary();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "배당형 배당수익률 (%)",
              value: a.dividendReturnRate !== undefined ? a.dividendReturnRate : 3.5,
              min: 0.0,
              max: 10.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.dividendReturnRate = v;
                updatePsSummary();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          updatePsSummary();
          body.appendChild(psSummaryBox);
          body.appendChild(
            createSliderNumberRow({
              label: "연금 개시 나이 (목표 생활비 시작나이 자동 연동)",
              value: a.startAge,
              min: 55,
              max: 80,
              step: 1,
              unit: "세",
              syncRole: "linked-start-age",
              onChange: (v) => {
                a.startAge = v;
                syncPensionStartAgesWithTarget(v);
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          appendWithdrawalSubControls(body, a, rerender);

          // 연금저축 + IRP 합산 연간 1,500만원 절세 한도 설정
          body.appendChild(
            createCheckboxRow({
              label: "연금저축+IRP 합산 연 1,500만원(월 125만원) 절세 한도 내로 수령 제한",
              checked: a.capAnnualLimit !== undefined ? a.capAnnualLimit : true,
              onChange: (v) => {
                a.capAnnualLimit = v;
                if (currentState.assets.irp) {
                  currentState.assets.irp.capAnnualLimit = v;
                }
                renderAssetCards();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          if (a.capAnnualLimit !== false) {
            const psSharedBox = document.createElement("div");
            psSharedBox.style.cssText = "margin: 4px 0 8px 0; padding: 6px 10px; background: rgba(139, 92, 246, 0.08); border: 1px solid rgba(139, 92, 246, 0.25); border-radius: 6px; font-size: 12.5px; color: #ddd6fe; line-height: 1.4;";
            psSharedBox.innerHTML = "💡 <b>사적연금 합산 절세 한도</b>: 소득세법에 따라 <b>연금저축과 IRP 수령액의 합산</b>이 연 1,500만원(월 125만원) 이하로 자동 안분·제한되어 저율(3.3~5.5%) 분리과세가 유지됩니다.";
            body.appendChild(psSharedBox);
          }

          body.appendChild(
            createSliderNumberRow({
              label: "세액공제 받지 않은 비과세 원금 비중 (%)",
              value: a.nonTaxablePrincipalRatio,
              min: 0,
              max: 100,
              step: 5,
              unit: "%",
              onChange: (v) => {
                a.nonTaxablePrincipalRatio = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
        },
      },
      {
        key: "privatePension",
        title: "5. 개인연금 (확정 기간·월정액 연금)",
        color: ASSET_COLORS.priv,
        badgeFn: (a) =>
          `${a.startAge}세부터 ${a.payoutYears || 10}년 동안 · 월 ${fmtKoreanMoneyHint(a.monthlyPayout || a.fixedMonthly || 1.0)}`,
        buildBody: (body, a, rerender) => {
          const privBox = document.createElement("div");
          privBox.style.cssText = "margin-top: 6px; padding: 6px 10px; background: rgba(99, 102, 241, 0.08); border: 1px solid rgba(99, 102, 241, 0.25); border-radius: 6px; font-size: 12.5px; color: #c7d2fe;";
          const updatePrivBox = () => {
            privBox.innerHTML = `🛡️ 보험사 약관 확정 수령: <b>${a.startAge}세부터 ${(a.payoutYears || 10)}년 동안 매월 ${fmtKoreanMoneyHint(a.monthlyPayout || a.fixedMonthly || 1.0)}</b>씩 확정 유입됩니다.`;
          };

          body.appendChild(
            createSliderNumberRow({
              label: "연금 수령 개시 나이",
              value: a.startAge,
              min: 45,
              max: 85,
              step: 1,
              unit: "세",
              syncRole: "linked-start-age",
              onChange: (v) => {
                a.startAge = v;
                syncPensionStartAgesWithTarget(v);
                updatePrivBox();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "수령 기간 (몇 년 동안)",
              value: a.payoutYears !== undefined ? a.payoutYears : 10,
              min: 1,
              max: 40,
              step: 1,
              unit: "년",
              onChange: (v) => {
                a.payoutYears = v;
                updatePrivBox();
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "월 수령액 (월 얼마, 백만원)",
              value: a.monthlyPayout !== undefined ? a.monthlyPayout : (a.fixedMonthly || 1.0),
              min: 0.1,
              max: 20.0,
              step: 0.05,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.monthlyPayout = v;
                a.fixedMonthly = v;
                updatePrivBox();
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createCheckboxRow({
              label: "10년 이상 유지 비과세 연금보험 (세금·건보료 완전 제외)",
              checked: a.isTaxFree,
              onChange: (v) => {
                a.isTaxFree = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          updatePrivBox();
          body.appendChild(privBox);
        },
      },
      {
        key: "stockPortfolio",
        title: "6. 주식투자액 (배당 + 지분매도)",
        color: ASSET_COLORS.stock,
        badgeFn: (a) =>
          `현재 ${fmtKoreanMoneyHint(a.currentBalance)} · 배당 ${a.dividendRate}%`,
        buildBody: (body, a, rerender) => {
          body.appendChild(
            createSliderNumberRow({
              label: "현재 주식투자 평가액 (백만원)",
              value: a.currentBalance,
              min: 0,
              max: 3000,
              step: 10,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.currentBalance = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );

          body.appendChild(
            createSliderNumberRow({
              label: "연평균 주가상승률 (자본 운영수익률, %)",
              value: a.priceReturnRate,
              min: -5.0,
              max: 15.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.priceReturnRate = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "연평균 배당수익률 (세전, %)",
              value: a.dividendRate,
              min: 0.0,
              max: 12.0,
              step: 0.1,
              unit: "%",
              onChange: (v) => {
                a.dividendRate = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "현금흐름(배당 수령/인출) 개시 나이 (개시 전 배당 재투자)",
              value: a.startAge,
              min: 45,
              max: 85,
              step: 1,
              unit: "세",
              syncRole: "linked-start-age",
              onChange: (v) => {
                a.startAge = v;
                syncPensionStartAgesWithTarget(v);
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          const stockAuto = appendCifModeSelect(body, a, rerender);
          if (!stockAuto) body.appendChild(
            createSelectRow({
              label: "배당금 외 추가 지분(원금+수익) 매도 인출 방식",
              value: a.principalWithdrawalMode,
              options: [
                { value: "none", label: "지분 매도 안 함 (배당금만 현금 수령)" },
                { value: "fixed", label: "배당금 + 매월 정액 지분 매도" },
                { value: "rate", label: "배당금 + 매년 잔액의 일정 비율(%) 지분 매도" },
              ],
              onChange: (v) => {
                a.principalWithdrawalMode = v;
                rerender();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          if (stockAuto) {
            // 자동조절 시 지분매도 설정 숨김
          } else if (a.principalWithdrawalMode === "fixed") {
            body.appendChild(
              createSliderNumberRow({
                label: "매월 추가 지분 매도액 (백만원)",
                value: a.fixedMonthlySell,
                min: 0.1,
                max: 10.0,
                step: 0.1,
                unit: "백만",
                isMoney: true,
                onChange: (v) => {
                  a.fixedMonthlySell = v;
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
          } else if (a.principalWithdrawalMode === "rate") {
            body.appendChild(
              createSliderNumberRow({
                label: "매년 잔액 대비 지분 매도 비율 (%)",
                value: a.sellRate,
                min: 0.5,
                max: 15.0,
                step: 0.2,
                unit: "%",
                onChange: (v) => {
                  a.sellRate = v;
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
          }
          body.appendChild(
            createSliderNumberRow({
              label: "해외주식 비중 (지분 매도 시 연 250만원 공제 후 22% 양도세)",
              value: a.foreignStockRatio,
              min: 0,
              max: 100,
              step: 5,
              unit: "%",
              onChange: (v) => {
                a.foreignStockRatio = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
        },
      },
      {
        key: "isa",
        title: "6-1. ISA (개인종합자산관리계좌)",
        color: ASSET_COLORS.isa,
        badgeFn: (a) =>
          a.enabled
            ? `${a.currentBalance > 0 ? `현재 ${fmtKoreanMoneyHint(a.currentBalance)} · ` : ""}월 ${fmtKoreanMoneyHint(a.monthlyContrib)} 납입 · 만기 후 연금 이전 ${a.transferRatio}%`
            : "사용 안 함",
        buildBody: (body, a, rerender) => {
          const note = document.createElement("div");
          note.style.cssText = "padding: 6px 10px; background: rgba(132, 204, 22, 0.08); border: 1px solid rgba(132, 204, 22, 0.3); border-radius: 6px; font-size: 13px; line-height: 1.5; color: #d9f99d;";
          note.innerHTML = "만기(의무 가입기간)마다 이익을 정산합니다: 비과세 한도까지는 무세금, 초과분은 9.9% 분리과세. 정산한 자금은 연금저축으로 이전(이전액의 10%, 연 최대 300만원 세액공제)하거나 현금으로 인출하고, 나머지는 재가입합니다. 연금저축 이전은 <b>연금저축 자산이 켜져 있을 때만</b> 적용됩니다.";
          body.appendChild(note);
          const slider = (label, key, min, max, step, unit, extra = {}) =>
            body.appendChild(
              createSliderNumberRow({
                label, value: a[key], min, max, step, unit, ...extra,
                onChange: (v) => {
                  a[key] = v;
                  updateAssetBadges();
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
          slider("현재 ISA 평가액 (백만원)", "currentBalance", 0, 300, 1, "백만", { isMoney: true });
          slider("평가액 중 납입 원금 비중 (%)", "currentPrincipalRatio", 50, 100, 1, "%");
          slider("월 납입액 (백만원)", "monthlyContrib", 0, 5, 0.05, "백만", { isMoney: true });
          slider("납입 종료 나이", "contribEndAge", 40, 75, 1, "세");
          slider("연 납입한도 (백만원)", "annualLimit", 0, 40, 1, "백만", { isMoney: true });
          slider("총 납입한도 (백만원)", "totalLimit", 0, 200, 5, "백만", { isMoney: true });
          slider("ISA 연 수익률 (자본, %)", "returnRate", -5, 12, 0.1, "%");
          slider("ISA 연 배당·분배 수익률 (%)", "dividendRate", 0, 8, 0.1, "%");
          slider("첫 만기까지 남은 기간 (년)", "maturityYears", 1, 10, 1, "년");
          slider("재가입 주기 (의무 가입기간, 년)", "termYears", 3, 10, 1, "년");
          body.appendChild(
            createSelectRow({
              label: "ISA 비과세 한도",
              value: String(a.exemptLimit),
              options: [
                { value: "2", label: "일반형 200만원" },
                { value: "4", label: "서민형 400만원" },
                { value: "5", label: "일반형 500만원 (개정안 기준)" },
                { value: "10", label: "서민형 1,000만원 (개정안 기준)" },
              ],
              onChange: (v) => {
                a.exemptLimit = Number(v);
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          slider("만기 자금 중 연금저축 이전 비율 (%)", "transferRatio", 0, 100, 5, "%");
          slider("만기 자금 중 현금 인출 비율 (%)", "withdrawRatio", 0, 100, 5, "%");
        },
      },
      {
        key: "housing",
        title: "7. 거주주택 (주택연금화 옵션)",
        color: ASSET_COLORS.housing,
        badgeFn: (a) =>
          a.useReverseMortgage
            ? `시세 ${fmtKoreanMoneyHint(a.currentMarketPrice)} · ${a.rmStartAge}세 주택연금`
            : `시세 ${fmtKoreanMoneyHint(a.currentMarketPrice)} · 주택연금 미사용`,
        buildBody: (body, a, rerender) => {
          body.appendChild(
            createSliderNumberRow({
              label: "현재 거주주택 시세 (백만원)",
              value: a.currentMarketPrice,
              min: 100,
              max: 3000,
              step: 10,
              unit: "백만",
              isMoney: true,
              onChange: (v) => {
                a.currentMarketPrice = v;
                updateAssetBadges();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "시세 대비 공시가격 비율 (건보료·재산세 과표 산정용)",
              value: a.officialPriceRatio,
              min: 50,
              max: 90,
              step: 1,
              unit: "%",
              onChange: (v) => {
                a.officialPriceRatio = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createSliderNumberRow({
              label: "주택가격 연평균 상승률 (%)",
              value: a.priceGrowthRate,
              min: -2.0,
              max: 8.0,
              step: 0.2,
              unit: "%",
              onChange: (v) => {
                a.priceGrowthRate = v;
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          body.appendChild(
            createCheckboxRow({
              label: "주택연금(역모기지) 가입 활성화 (비과세 현금흐름 창출)",
              checked: a.useReverseMortgage,
              onChange: (v) => {
                a.useReverseMortgage = v;
                updateAssetBadges();
                rerender();
                recalculateAndRender();
                scheduleAutoSave();
              },
            })
          );
          if (a.useReverseMortgage) {
            body.appendChild(
              createSliderNumberRow({
                label: "주택연금 개시 나이 (55세 이상)",
                value: a.rmStartAge,
                min: 55,
                max: 90,
                step: 1,
                unit: "세",
                onChange: (v) => {
                  a.rmStartAge = v;
                  updateAssetBadges();
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
            body.appendChild(
              createSelectRow({
                label: "주택연금 월 수령액 산정 방식",
                value: a.rmCalcMode,
                options: [
                  {
                    value: "auto",
                    label: "한국주택금융공사(HF) 연령·주택가격 지급률표 자동 계산",
                  },
                  { value: "manual", label: "예상 월 수령액 직접 입력" },
                ],
                onChange: (v) => {
                  a.rmCalcMode = v;
                  rerender();
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
            if (a.rmCalcMode === "manual") {
              body.appendChild(
                createSliderNumberRow({
                  label: "주택연금 월 수령액 직접 지정 (백만원)",
                  value: a.rmManualMonthly,
                  min: 0.2,
                  max: 6.0,
                  step: 0.05,
                  unit: "백만",
                  isMoney: true,
                  onChange: (v) => {
                    a.rmManualMonthly = v;
                    recalculateAndRender();
                    scheduleAutoSave();
                  },
                })
              );
            }
            body.appendChild(
              createSliderNumberRow({
                label: "주택연금 대출잔액 누적 금리+보증료 (잔여 주택순자산 계산용)",
                value: a.rmLoanRate,
                min: 2.0,
                max: 8.0,
                step: 0.1,
                unit: "%",
                onChange: (v) => {
                  a.rmLoanRate = v;
                  recalculateAndRender();
                  scheduleAutoSave();
                },
              })
            );
          }

          // ---- 주택 매각(다운사이징·월세 전환) ----
          if (!a.sale || typeof a.sale !== "object") a.sale = { enabled: false, age: 70, newPriceRatio: 60, costRate: 3, depositRatio: 0 };
          const sale = a.sale;
          const saleBox = document.createElement("div");
          saleBox.className = "ph-box";
          const saleTitle = document.createElement("label");
          saleTitle.className = "ev-fixed";
          const saleChk = document.createElement("input");
          saleChk.type = "checkbox";
          saleChk.checked = !!sale.enabled;
          saleChk.addEventListener("change", () => { sale.enabled = saleChk.checked; rerender(); recalculateAndRender(); scheduleAutoSave(); });
          saleTitle.appendChild(saleChk);
          saleTitle.appendChild(document.createTextNode(" 🏠 주택 매각(다운사이징·월세 전환) — 주택연금 가입 후에는 적용 안 됨"));
          saleBox.appendChild(saleTitle);
          if (sale.enabled) {
            const row = document.createElement("div");
            row.className = "ph-row";
            const f = (label, val, min, max, step, on) => {
              const w = document.createElement("label");
              w.className = "ph-field";
              const sp = document.createElement("span");
              sp.textContent = label;
              const i = document.createElement("input");
              i.type = "number"; i.className = "num-input"; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(val);
              i.addEventListener("input", () => { const v = Number(i.value); if (Number.isFinite(v)) { on(Math.max(min, Math.min(max, v))); recalculateAndRender(); scheduleAutoSave(); } });
              w.appendChild(sp); w.appendChild(i);
              return w;
            };
            row.appendChild(f("매각 나이", sale.age, 55, 100, 1, (v) => { sale.age = Math.round(v); }));
            row.appendChild(f("이사 후 주택가격(매각가 %, 0=월세)", sale.newPriceRatio, 0, 100, 5, (v) => { sale.newPriceRatio = v; }));
            row.appendChild(f("거래비용(%)", sale.costRate, 0, 30, 0.5, (v) => { sale.costRate = v; }));
            row.appendChild(f("월세 보증금(매각가 %)", sale.depositRatio, 0, 100, 1, (v) => { sale.depositRatio = v; }));
            saleBox.appendChild(row);
            const hint = document.createElement("div");
            hint.className = "ph-help";
            hint.textContent = "해당 나이 1월에 매각해 (매각가 − 거래비용 − 이사 후 주택가격 − 보증금)을 주식 투자 계좌에 넣습니다. 월세는 생애 이벤트에 반복 지출로, 보증금 반환은 일시 수입으로 직접 넣으세요. 두 방법을 나란히 비교하려면 하단 '주택 활용 비교'를 쓰세요.";
            saleBox.appendChild(hint);
          }
          body.appendChild(saleBox);
        },
      },
    ];

    for (const def of cardDefs) {
      const assetObj = assets[def.key];
      const card = document.createElement("div");
      card.className = `asset-card ${assetObj.enabled ? "" : "disabled-asset"}`;
      card.dataset.assetKey = def.key;

      const header = document.createElement("div");
      header.className = "asset-card-header";

      const titleWrap = document.createElement("div");
      titleWrap.className = "asset-title-wrap";

      const dot = document.createElement("span");
      dot.className = "color-dot";
      dot.style.background = def.color;

      const titleText = document.createElement("span");
      titleText.textContent = def.title;

      titleWrap.appendChild(dot);
      titleWrap.appendChild(titleText);

      const rightWrap = document.createElement("div");
      rightWrap.className = "asset-header-right";

      const badge = document.createElement("span");
      badge.className = "asset-summary-badge";
      badge.id = `badge-${def.key}`;
      badge.textContent = def.badgeFn(assetObj);

      const enableChk = document.createElement("input");
      enableChk.type = "checkbox";
      enableChk.checked = Boolean(assetObj.enabled);
      enableChk.title = "이 자산을 시뮬레이션에 포함/제외";
      enableChk.style.width = "16px";
      enableChk.style.height = "16px";
      enableChk.style.accentColor = def.color;
      enableChk.addEventListener("click", (e) => {
        e.stopPropagation();
        assetObj.enabled = enableChk.checked;
        card.className = `asset-card ${assetObj.enabled ? "" : "disabled-asset"}`;
        recalculateAndRender();
        scheduleAutoSave();
      });

      rightWrap.appendChild(badge);
      rightWrap.appendChild(enableChk);

      header.appendChild(titleWrap);
      header.appendChild(rightWrap);

      const body = document.createElement("div");
      body.className = `asset-card-body ${collapsedCardMap[def.key] ? "collapsed" : ""
        }`;

      const rebuildBody = () => {
        body.innerHTML = "";
        def.buildBody(body, assetObj, rebuildBody);
      };
      rebuildBody();

      header.addEventListener("click", () => {
        collapsedCardMap[def.key] = !collapsedCardMap[def.key];
        body.className = `asset-card-body ${collapsedCardMap[def.key] ? "collapsed" : ""
          }`;
      });

      card.appendChild(header);
      card.appendChild(body);
      container.appendChild(card);
    }
  }

  function updateAssetBadges() {
    const a = currentState.assets;
    const map = {
      earnedIncome: `${a.earnedIncome.startAge}세부터 ${a.earnedIncome.workYears}년 동안 · 월 ${fmtKoreanMoneyHint(a.earnedIncome.monthlyGrossSalary)}(세전)${Array.isArray(a.earnedIncome.phases) && a.earnedIncome.phases.length ? ` · 추가 구간 ${a.earnedIncome.phases.length}개` : ""}`,
      nationalPension: `${a.nationalPension.startAge}세 개시 · 월 ${fmtKoreanMoneyHint(
        a.nationalPension.monthlyAmountAtStart
      )}`,
      dcPension: `현재 ${fmtKoreanMoneyHint(a.dcPension.currentBalance)} · ${a.dcPension.startAge
        }세 개시`,
      irp: `현재 ${fmtKoreanMoneyHint(a.irp.currentBalance)} · ${a.irp.startAge}세 개시`,
      pensionSavings: `현재 ${fmtKoreanMoneyHint(
        a.pensionSavings.currentBalance
      )} · ${a.pensionSavings.startAge}세 개시`,
      privatePension: `${a.privatePension.startAge}세부터 ${a.privatePension.payoutYears || 10}년 동안 · 월 ${fmtKoreanMoneyHint(
        a.privatePension.monthlyPayout || a.privatePension.fixedMonthly || 1.0
      )}`,
      stockPortfolio: `현재 ${fmtKoreanMoneyHint(
        a.stockPortfolio.currentBalance
      )} · 배당 ${a.stockPortfolio.dividendRate}%`,
      isa: a.isa.enabled
        ? `${a.isa.currentBalance > 0 ? `현재 ${fmtKoreanMoneyHint(a.isa.currentBalance)} · ` : ""}월 ${fmtKoreanMoneyHint(a.isa.monthlyContrib)} 납입 · 만기 후 연금 이전 ${a.isa.transferRatio}%`
        : "사용 안 함",
      housing: a.housing.useReverseMortgage
        ? `시세 ${fmtKoreanMoneyHint(a.housing.currentMarketPrice)} · ${a.housing.rmStartAge
        }세 주택연금`
        : `시세 ${fmtKoreanMoneyHint(a.housing.currentMarketPrice)} · 주택연금 미사용`,
    };
    for (const [k, text] of Object.entries(map)) {
      const el = document.getElementById(`badge-${k}`);
      if (el) el.textContent = text;
    }
  }

  function rebuildAllControls() {
    renderPresetList();
    renderTargetPanel();
    renderEventsPanel();
    updateOptionBadges(true);
    renderSpousePanel();
    renderUnemploymentPanel();
    renderNhisContinuePanel();
    renderBasicPensionPanel();
    renderGlobalConfig();
    renderAssetCards();
    syncTopSegmentButtons();
  }

  function syncTopSegmentButtons() {
    const valToggle = document.getElementById("valueModeToggle");
    if (valToggle) {
      for (const btn of valToggle.querySelectorAll(".seg-btn")) {
        btn.classList.toggle(
          "active",
          btn.dataset.mode === currentState.meta.valueMode
        );
      }
    }
    const intToggle = document.getElementById("intervalModeToggle");
    if (intToggle) {
      for (const btn of intToggle.querySelectorAll(".seg-btn")) {
        btn.classList.toggle(
          "active",
          btn.dataset.interval === currentState.meta.chartInterval
        );
      }
    }
  }

  // =========================================================================
  // KPI 카드 및 상세 테이블 업데이트
  // =========================================================================

  // ---- 퇴직·가계 옵션 패널 배지(켜짐/꺼짐 요약)와 내 플랜 신호등 ----
  function updateOptionBadges(autoOpen) {
    const st = currentState;
    const man = (v) => `${Math.round(v * 100).toLocaleString("ko-KR")}만원`;
    const info = {
      "spouse-panel": st.spouse && st.spouse.enabled ? `켜짐 · 배우자 ${Number(st.meta.currentAge) + Number(st.spouse.ageDiff)}세 가정` : null,
      "nhis-continue-panel": st.nhisContinue && st.nhisContinue.enabled ? `켜짐 · ${st.nhisContinue.startAge}세부터 36개월` : null,
      "basic-pension-panel": st.basicPension && st.basicPension.enabled ? `켜짐 · ${st.basicPension.startAge}세부터 월 ${man(st.basicPension.monthly)}` : null,
      "unemployment-panel": null,
    };
    if (st.unemployment && st.unemployment.enabled) {
      const p = window.SimulatorEngine._internal.planUnemployment(st.unemployment, Number(st.meta.currentAge));
      info["unemployment-panel"] = p && p.eligible ? `켜짐 · ${st.unemployment.startAge}세 · 총 약 ${man(p.total)}` : "켜짐 · 수급 자격 없음";
    }
    for (const id of Object.keys(info)) {
      const panel = document.getElementById(id), badge = document.getElementById(id + "-badge");
      if (!panel || !badge) continue;
      badge.textContent = info[id] || "꺼짐";
      badge.classList.toggle("on", !!info[id]);
      if (autoOpen) panel.open = !!info[id];
    }
  }

  // 결과 맨 위 '한 줄 결론': 매달 손에 쥐는 돈, 자산 유지, 월급·국민연금 사이 공백, 지금 할 일 3가지
  function conclusionFacts(sim, state) {
    const rec = sim.yearlyRecords, s = sim.summary, last = rec[rec.length - 1];
    const salaryEnd = (() => { let a = null; rec.forEach((r) => { if (r.salary > 0.005) a = r.age; }); return a; })();
    const retireAge = salaryEnd === null ? rec[0].age : salaryEnd + 1;
    const npRec = rec.find((r) => r.np > 0.005);
    const npAge = npRec ? npRec.age : null;
    const dep = rec.find((r, i) => i > 0 && r.balances.financialTotal < 0.05 && rec[i - 1].balances.financialTotal >= 0.05);
    const gapRecs = npAge !== null ? rec.filter((r) => r.age >= retireAge && r.age < npAge) : [];
    const gapAvg = gapRecs.length ? gapRecs.reduce((t, r) => t + r.netCif, 0) / gapRecs.length : null;
    return { retireAge, npAge, depAge: dep && dep.age < last.age ? dep.age : null, endAge: last.age, avgNet: s.avgNetCif,
      gapYears: gapRecs.length, gapFrom: gapRecs.length ? gapRecs[0].age : null, gapTo: gapRecs.length ? gapRecs[gapRecs.length - 1].age : null, gapAvg,
      real: state.meta && state.meta.valueMode === "real" };
  }
  function renderConclusion(sim) {
    const box = document.getElementById("conclusionCard");
    if (!box || !sim) return;
    const f = conclusionFacts(sim, currentState);
    const W = (v) => fmtKoreanMoneyHint(v);
    const basis = f.real ? "오늘 돈 가치" : "그때 금액";
    const line1 = `${f.retireAge}세 은퇴 후 매달 평균 <b>${W(f.avgNet)}</b>을 손에 쥡니다 <small>(세금·건보료 뺀 뒤, ${basis})</small>.`;
    const line2 = f.depAge === null
      ? `금융자산은 <b class="ok">${f.endAge}세까지 남습니다</b>.`
      : `금융자산이 <b class="bad">${f.depAge}세에 바닥납니다</b>. 생활비나 연금 받는 시기를 조정해야 합니다.`;
    let gap = "";
    const gapLow = f.gapAvg !== null && f.gapAvg < Math.max(0.5, f.avgNet * 0.5);
    if (f.gapYears > 0) {
      gap = `<div class="cc-gap ${gapLow ? "bad" : ""}"><b>${f.gapFrom}~${f.gapTo}세 (${f.gapYears}년)</b>는 월급도 국민연금도 없는 기간입니다. ` +
        (gapLow ? `이 기간 월 수입이 평균 <b>${W(f.gapAvg)}</b>뿐입니다. 퇴직연금·연금저축을 이 기간에 나눠 받도록 계획하세요.` : `이 기간에는 퇴직연금·저축 등으로 월 평균 <b>${W(f.gapAvg)}</b>을 씁니다.`) + "</div>";
    }
    // 지금 할 일 3가지(결과에 따라 고름)
    const todo = [];
    const curAge = Number(currentState.meta.currentAge);
    if (curAge < f.retireAge + 2) todo.push(["retire-plan.html", "📆 정년 준비 일정 보기", "퇴직 전후 기한 있는 일을 날짜순으로"]);
    if (f.depAge !== null) todo.push(["#target-panel", "🎯 목표 생활비 맞추기", "어디서 얼마를 꺼내 쓸지 자동으로 조절"]);
    if (gapLow) todo.push(["bridge.html", "🌉 소득 공백 메우기", "국민연금 전 기간 생활비 계획"]);
    let warnTxt = "";
    try { warnTxt = window.SimulatorAnalysis.analyzeThresholds(window.SimulatorEngine, currentState).map((w) => w.text).join(" "); } catch (_) {}
    if (/2,000만원/.test(warnTxt)) todo.push(["financial-income.html", "💰 금융소득 2,000만원 관리", "배당·이자가 기준을 넘는 해가 있습니다"]);
    if (/1,500만원/.test(warnTxt)) todo.push(["#strategyPanel", "🧮 연금 받는 순서·금액 조절", "사적연금이 연 1,500만원을 넘는 해가 있습니다"]);
    todo.push(["year-end.html", "📅 올해 절세 점검", "세액공제 한도·ISA·금융소득"]);
    todo.push(["nhis.html", "🩺 퇴직 후 건강보험", "피부양자·임의계속·지역 보험료 비교"]);
    const picks = todo.filter((t, i) => todo.findIndex((x) => x[0] === t[0]) === i).slice(0, 3);
    box.innerHTML = `<div class="cc-head"><span class="cc-tag">한 줄 결론</span><div class="cc-acts"><button type="button" class="cc-btn" id="ccCopy">📋 결론 복사</button><button type="button" class="cc-btn" id="ccShare">🔗 공유</button></div></div>
      <p class="cc-main">${line1} ${line2}</p>${gap}
      <div class="cc-todo"><span>지금 할 일</span>${picks.map((t, i) => `<a href="${t[0]}"><b>${i + 1}. ${t[1]}</b><small>${t[2]}</small></a>`).join("")}</div>`;
    const plain = box.querySelector(".cc-main").textContent.replace(/\s+/g, " ").trim() + (gap ? " " + box.querySelector(".cc-gap").textContent.trim() : "");
    box.querySelector("#ccCopy").addEventListener("click", async (e) => {
      try { await navigator.clipboard.writeText(plain + "\n(노후 현금흐름 시뮬레이션 결과, 참고용 추정치)"); e.target.textContent = "✅ 복사됨"; setTimeout(() => { e.target.textContent = "📋 결론 복사"; }, 1500); } catch (_) { e.target.textContent = "복사 안 됨"; }
    });
    box.querySelector("#ccShare").addEventListener("click", () => { const b = document.getElementById("btnShare"); if (b) b.click(); });
    // 목차 링크(#패널)는 접힌 패널·닫힌 분석 패널을 펼칩니다.
    box.querySelectorAll('.cc-todo a[href^="#"]').forEach((a) => a.addEventListener("click", () => {
      const t = document.getElementById(a.getAttribute("href").slice(1));
      if (t && t.tagName === "DETAILS") t.open = true;
      if (t && t.classList.contains("collapsed")) { t.classList.remove("collapsed"); const h = t.querySelector(".panel-box-header"); if (h) h.setAttribute("aria-expanded", "true"); }
    }));
  }

  function renderPlanSignal(sim) {
    const box = document.getElementById("planSignal");
    if (!box || !sim) return;
    const rec = sim.yearlyRecords, s = sim.summary, last = rec[rec.length - 1];
    const dep = rec.find((r, i) => i > 0 && r.balances.financialTotal < 0.05 && rec[i - 1].balances.financialTotal >= 0.05);
    const depAge = dep && dep.age < last.age ? dep.age : null;
    const sigs = [];
    const light = (c, label, text) => `<div class="sig ${c}"><span class="dot" aria-hidden="true"></span><span><b>${label}</b>${text}</span></div>`;
    // 1) 자금 수명
    if (depAge === null) sigs.push(light("g", "자금 수명", `종료 나이(${last.age}세)까지 금융자산 유지`));
    else sigs.push(light(depAge >= 85 ? "y" : "r", "자금 수명", `${depAge}세에 금융자산 소진`));
    // 2) 목표 충족
    if (s.targetEnabled) {
      const sy = s.shortfallYears;
      sigs.push(light(sy === 0 ? "g" : sy <= 3 ? "y" : "r", "목표 월 생활비", sy === 0 ? "전 기간 충족" : `${sy}년 미달 (${s.firstShortfallAge}세부터)`));
    } else sigs.push(light("", "목표 월 생활비", "목표 생활비 꺼짐"));
    // 3) 세금·보험료 부담
    const eff = Number(s.effectiveDeductionRate);
    if (Number.isFinite(eff)) sigs.push(light(eff < 10 ? "g" : eff < 15 ? "y" : "r", "세금·보험료 부담", `수입의 약 ${eff.toFixed(1)}%`));
    // 4) 목표 생활비 미달 아님 + 이벤트 자금 부족
    if (s.eventUnfundedTotal > 0.05) sigs.push(light("r", "일시 지출", `자금 부족 ${s.firstEventUnfundedAge}세부터`));
    box.innerHTML = sigs.join("");
  }

  function renderKpisAndTable(simResult) {
    const s = simResult.summary;

    document.getElementById("kpiAvgGross").textContent = fmtKoreanMoneyHint(s.avgGrossCif);
    document.getElementById("kpiAvgGrossSub").textContent = "매달, 세금·건보료 빼기 전";

    document.getElementById("kpiAvgNet").textContent = fmtKoreanMoneyHint(s.avgNetCif);
    document.getElementById("kpiAvgNetSub").textContent = "매달 손에 쥐는 돈(세금·건보료 뺀 뒤)";

    document.getElementById("kpiAvgCost").textContent = "-" + fmtKoreanMoneyHint(s.avgMonthlyCost);
    document.getElementById("kpiAvgCostSub").textContent = `매달 나가는 세금·건보료 (수입의 ${s.effectiveDeductionRate.toFixed(1)}%)`;

    document.getElementById("kpiAge65And75").textContent = `${fmtMillion(s.age65NetCif)} / ${fmtMillion(s.age75NetCif)}만원`;
    document.getElementById("kpiPeakSub").textContent = `가장 많은 해: ${s.peakAge}세 (월 ${fmtKoreanMoneyHint(s.peakNetCif)})`;

    document.getElementById("kpiFinalBalance").textContent = fmtKoreanMoneyHint(s.finalFinancialBalance);
    const finRealStr = (s.finalFinancialBalanceReal !== undefined) ? fmtKoreanMoneyHint(s.finalFinancialBalanceReal) : fmtKoreanMoneyHint(s.finalFinancialBalance);
    const nwRealStr = (s.finalNetWorthReal !== undefined) ? fmtKoreanMoneyHint(s.finalNetWorthReal) : fmtKoreanMoneyHint(s.finalNetWorth);
    document.getElementById(
      "kpiFinalBalanceSub"
    ).innerHTML = `금융 ${fmtKoreanMoneyHint(s.finalFinancialBalance)} · 순자산 ${fmtKoreanMoneyHint(s.finalNetWorth)}<br/><span style="color: var(--text-muted); font-weight: normal;">(오늘 돈 가치로: 금융 ${finRealStr} · 순자산 ${nwRealStr})</span>`;

    const kT = document.getElementById("kpiTarget");
    const kTs = document.getElementById("kpiTargetSub");
    const t = currentState.target;
    if (!t.enabled) {
      kT.textContent = "미설정";
      kTs.textContent = "좌측 🎯 패널에서 목표 생활비를 켜세요";
    } else if (s.autoAssetCount === 0) {
      kT.textContent = `월 ${fmtKoreanMoneyHint(t.netMonthly)} 목표`;
      kTs.textContent = "⚠ '자동조절' 자산이 없어 비교만 표시됩니다";
    } else if (s.shortfallYears === 0) {
      kT.textContent = "✅ 전 기간 충족";
      kTs.textContent = `${t.startAge}세부터 월 ${fmtKoreanMoneyHint(t.netMonthly)}(${t.measure === "net" ? "세후" : "세전"}, ${t.basis === "real" ? "현재가치" : "명목"})`;
    } else {
      kT.textContent = `⚠ ${s.firstShortfallAge}세부터 부족`;
      kT.style.color = "var(--accent-rose)";
      kTs.textContent = `미달 ${s.shortfallYears}년 · 누적 부족 ${fmtKoreanMoneyHint(s.totalShortfallAnnual)}(명목)`;
    }
    if (s.shortfallYears === 0) kT.style.color = "var(--accent-yellow)";

    // 연도별 상세 테이블 렌더링
    const tbody = document.getElementById("simTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    for (const r of simResult.yearlyRecords) {
      const tr = document.createElement("tr");
      const nhisAndProp = r.nhis + r.propertyTax;

      tr.innerHTML = `
        <td>${r.age}세 (${r.year})</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="salary" style="cursor: pointer; text-decoration: underline dotted; color: #5eead4;">${fmtMillion(r.salary)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="np" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.np)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="dc" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.dc)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="irp" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.irp)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="ps" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.ps)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="priv" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.priv)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="stock" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.stock)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="isa" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.isa)}</td>
        <td class="cif-cell" data-age="${r.age}" data-asset="housingRm" style="cursor: pointer; text-decoration: underline dotted;">${fmtMillion(r.housingRm)}</td>
        <td class="col-cif-val" style="font-weight: 700; color: #f8fafc;">${fmtMillion(r.grossCif)}</td>
        <td class="col-cif-val tax-cell" data-age="${r.age}" style="color: #fda4af; cursor: pointer; text-decoration: underline dotted;">-${fmtMillion(r.tax)}</td>
        <td class="col-cif-val" style="color: #fda4af;">-${fmtMillion(nhisAndProp)}</td>
        <td class="col-cif-val" style="font-weight: 800; color: #38bdf8;">${fmtMillion(r.netCif)}</td>
        <td style="color: ${r.shortfall > 0.005 ? "var(--accent-rose)" : "var(--accent-yellow)"};">${r.target === null
          ? "-"
          : `${fmtMillion(r.target)}${r.shortfall > 0.005 ? ` / -${fmtMillion(r.shortfall)}` : " ✓"}`
        }</td>
        <td style="text-align: left; color: #fde68a;">${r.fillDesc || "-"}</td>
        <td style="text-align: left; color: #f9a8d4;">${(r.eventItems || []).map((it) => `${it.kind === "in" ? "＋" : "－"}${esc(it.label)} ${fmtMillion(it.amount, 1)}${it.unfunded > 0.005 ? ` (부족 ${fmtMillion(it.unfunded, 1)})` : ""}`).join("<br/>") || "-"}</td>
        <td style="text-align: center;"><span class="tax-badge">${r.chosenTaxRule}</span></td>
        <td style="font-weight: 700; color: #38bdf8;">${fmtMillion(r.netCif * 12.0, 1)}</td>
        <td style="color: #fda4af;">-${fmtMillion(r.totalCost * 12.0, 1)}</td>
        <td class="delta-cell" data-age="${r.age}" style="color: ${r.assetDelta.financialTotal >= 0 ? 'var(--accent-blue)' : 'var(--accent-rose)'}; font-weight: 700; cursor: pointer; text-decoration: underline dotted;">${r.assetDelta.financialTotal >= 0 ? '+' : ''}${fmtMillion(r.assetDelta.financialTotal, 1)}</td>
        <td class="balance-cell" data-age="${r.age}" style="color: #10b981; font-weight: 700; cursor: pointer; text-decoration: underline dotted;">${fmtMillion(
          r.balances.financialTotal,
          1
        )}</td>
        <td style="color: #10b981;">${fmtMillion(r.balances.netWorth, 1)}</td>
      `;
      tbody.appendChild(tr);
    }

    // 잔여 금융자산 및 자산증가액 셀 마우스 호버 시 구성 자산 툴팁 연결
    bindTableBalanceTooltips(simResult);
  }

  // =========================================================================
  // 고해상도 캔버스 차트 렌더러 (1. 월간 CIF 누적 차트 / 2. 잔여 자산 추이 차트)
  // =========================================================================

  let cifChartHitRegions = [];
  let balanceChartHitRegions = [];

  function setupHiDPICanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(300, Math.floor(rect.width * dpr));
    const targetH = Math.max(180, Math.floor(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: rect.width, height: rect.height };
  }

  function calcNiceMaxY(maxVal) {
    if (maxVal <= 0.5) return 1.0;
    const raw = maxVal * 1.15;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    let step;
    if (norm <= 1.5) step = 1.5;
    else if (norm <= 2) step = 2;
    else if (norm <= 3) step = 3;
    else if (norm <= 4) step = 4;
    else if (norm <= 5) step = 5;
    else if (norm <= 6) step = 6;
    else if (norm <= 8) step = 8;
    else step = 10;
    return step * mag;
  }

  // 1) 메인 차트: 월간 현금흐름(CIF) 추이 (가로축: 시간, 세로축: 백만원 단위)
  function drawCifChart(simResult) {
    const canvas = document.getElementById("cifChartCanvas");
    if (!canvas) return;
    const { ctx, width, height } = setupHiDPICanvas(canvas);

    const isMonthly = currentState.meta.chartInterval === "monthly";
    const records = isMonthly ? simResult.monthlyRecords : simResult.yearlyRecords;
    if (!records || records.length === 0) return;

    const padLeft = 64;
    const padRight = 24;
    const padTop = 34;
    const padBottom = 42;
    const plotW = Math.max(50, width - padLeft - padRight);
    const plotH = Math.max(50, height - padTop - padBottom);

    ctx.clearRect(0, 0, width, height);

    let maxVal = 0;
    for (const r of records) {
      if (r.grossCif > maxVal) maxVal = r.grossCif;
      if (r.target !== null && r.target > maxVal) maxVal = r.target;
    }
    const yMax = calcNiceMaxY(maxVal);

    // Y축 그리드 및 백만원 단위 눈금
    const yTicks = 5;
    ctx.font = "13px Pretendard, Malgun Gothic, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= yTicks; i++) {
      const val = (yMax / yTicks) * i;
      const y = padTop + plotH - (val / yMax) * plotH;

      ctx.strokeStyle = i === 0 ? cssVar("--border-strong", "#475569") : cssVar("--grid-line", "rgba(51, 65, 85, 0.55)");
      ctx.lineWidth = i === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = cssVar("--text-muted", "#94a3b8");
      ctx.fillText(
        fmtAxisMoney(val),
        padLeft - 8,
        y
      );
    }

    // Y축 단위 라벨
    ctx.save();
    ctx.fillStyle = cssVar("--text-secondary", "#cbd5e1");
    ctx.font = "bold 12.5px Pretendard, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("단위: 원/월", 8, 12);
    ctx.restore();

    const n = records.length;
    const stepX = plotW / n;
    const barW = Math.max(1.5, Math.min(28, stepX * (isMonthly ? 0.92 : 0.72)));

    cifChartHitRegions = [];

    const stackKeys = [
      { key: "salary", color: ASSET_COLORS.salary },
      { key: "np", color: ASSET_COLORS.np },
      { key: "dc", color: ASSET_COLORS.dc },
      { key: "irp", color: ASSET_COLORS.irp },
      { key: "ps", color: ASSET_COLORS.ps },
      { key: "priv", color: ASSET_COLORS.priv },
      { key: "stock", color: ASSET_COLORS.stock },
      { key: "isa", color: ASSET_COLORS.isa },
      { key: "housingRm", color: ASSET_COLORS.housing },
    ];

    const netPoints = [];

    for (let i = 0; i < n; i++) {
      const r = records[i];
      const cx = padLeft + i * stepX + stepX / 2;
      const bx = cx - barW / 2;

      let curBottomVal = 0;
      for (const sk of stackKeys) {
        const val = r[sk.key] || 0;
        if (val > 0.0001) {
          const topVal = curBottomVal + val;
          const yBottom = padTop + plotH - (curBottomVal / yMax) * plotH;
          const yTop = padTop + plotH - (topVal / yMax) * plotH;
          const h = Math.max(0.5, yBottom - yTop);

          ctx.fillStyle = sk.color;
          ctx.fillRect(bx, yTop, barW, h);
          curBottomVal = topVal;
        }
      }

      // 세금+건보료+재산세 차감 구간 표시 (Gross CIF 상단에서 Net CIF까지 붉은 반투명/빗금 오버레이)
      if (r.totalCost > 0.001 && r.grossCif > 0.001) {
        const yGross = padTop + plotH - (r.grossCif / yMax) * plotH;
        const yNet = padTop + plotH - (r.netCif / yMax) * plotH;
        const costH = Math.max(1, yNet - yGross);
        ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
        ctx.fillRect(bx, yGross, barW, costH);
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, yGross, barW, costH);
      }

      const netY = padTop + plotH - (r.netCif / yMax) * plotH;
      netPoints.push({ x: cx, y: netY, record: r });

      cifChartHitRegions.push({
        xLeft: padLeft + i * stepX,
        xRight: padLeft + (i + 1) * stepX,
        cx,
        record: r,
      });

      // X축 시간 라벨
      const shouldDrawLabel = isMonthly
        ? r.month === 1 && (r.age % 5 === 0 || i === 0)
        : r.age % 5 === 0 || i === 0 || i === n - 1;

      if (shouldDrawLabel) {
        ctx.fillStyle = cssVar("--text-muted", "#94a3b8");
        ctx.font = "12.5px Pretendard, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(`${r.age}세`, cx, padTop + plotH + 6);
        ctx.fillStyle = cssVar("--text-muted", "#64748b");
        ctx.font = "12px Pretendard, sans-serif";
        ctx.fillText(`(${r.year})`, cx, padTop + plotH + 20);
      }
    }

    // 세후 실수령액 (Net CIF) 꺾은선 렌더링
    if (netPoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = cssVar("--c-net", "#ffffff");
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      netPoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      if (!isMonthly) {
        for (const pt of netPoints) {
          ctx.fillStyle = cssVar("--bg-panel", "#0f172a");
          ctx.strokeStyle = cssVar("--accent-blue", "#38bdf8");
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 목표 생활비 점선
    const tgtPts = netPoints.filter((p) => p.record.target !== null);
    if (tgtPts.length > 0) {
      ctx.save();
      ctx.strokeStyle = cssVar("--accent-yellow", "#facc15");
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      tgtPts.forEach((p, idx) => {
        const y = padTop + plotH - (p.record.target / yMax) * plotH;
        if (idx === 0) ctx.moveTo(p.x - stepX / 2, y);
        ctx.lineTo(p.x + stepX / 2, y);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2) 보조 차트: 시간에 따른 잔여 자산 총액 추이 (고갈 시점 확인용)
  function drawBalanceChart(simResult) {
    const canvas = document.getElementById("balanceChartCanvas");
    if (!canvas) return;
    const { ctx, width, height } = setupHiDPICanvas(canvas);

    const records = simResult.yearlyRecords;
    if (!records || records.length === 0) return;

    const padLeft = 64;
    const padRight = 24;
    const padTop = 20;
    const padBottom = 38;
    const plotW = Math.max(50, width - padLeft - padRight);
    const plotH = Math.max(50, height - padTop - padBottom);

    ctx.clearRect(0, 0, width, height);

    const balKeys = [
      { key: "dc", label: "퇴직DC", color: ASSET_COLORS.dc },
      { key: "irp", label: "IRP", color: ASSET_COLORS.irp },
      { key: "ps", label: "연금저축", color: ASSET_COLORS.ps },
      { key: "stock", label: "주식투자", color: ASSET_COLORS.stock },
      { key: "isa", label: "ISA", color: ASSET_COLORS.isa },
    ];
    if (showHouseInBalanceChart) {
      balKeys.push({
        key: "house",
        label: "거주주택",
        color: ASSET_COLORS.housing,
      });
    }

    let maxBal = 0;
    for (const r of records) {
      const sum = balKeys.reduce((s, k) => s + (r.balances[k.key] || 0), 0);
      if (sum > maxBal) maxBal = sum;
    }
    const yMax = calcNiceMaxY(maxBal);

    // Y축 그리드
    const yTicks = 4;
    ctx.font = "12.5px Pretendard, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= yTicks; i++) {
      const val = (yMax / yTicks) * i;
      const y = padTop + plotH - (val / yMax) * plotH;
      ctx.strokeStyle = i === 0 ? cssVar("--border-strong", "#475569") : cssVar("--grid-line", "rgba(51, 65, 85, 0.5)");
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = cssVar("--text-muted", "#94a3b8");
      ctx.fillText(fmtAxisMoney(val), padLeft - 8, y);
    }

    const n = records.length;
    const stepX = plotW / n;
    const barW = Math.max(2, Math.min(26, stepX * 0.7));

    balanceChartHitRegions = [];

    for (let i = 0; i < n; i++) {
      const r = records[i];
      const cx = padLeft + i * stepX + stepX / 2;
      const bx = cx - barW / 2;

      let curBottom = 0;
      for (const bk of balKeys) {
        const val = r.balances[bk.key] || 0;
        if (val > 0.01) {
          const topVal = curBottom + val;
          const yBottom = padTop + plotH - (curBottom / yMax) * plotH;
          const yTop = padTop + plotH - (topVal / yMax) * plotH;
          ctx.fillStyle = bk.color;
          ctx.fillRect(bx, yTop, barW, Math.max(0.5, yBottom - yTop));
          curBottom = topVal;
        }
      }

      // 생애 이벤트 표시(▲ 수입 / ▼ 지출, 자금 부족이면 흰 테두리)
      if (r.eventItems && r.eventItems.length) {
        const hasOut = r.eventItems.some((it) => it.kind !== "in");
        const hasIn = r.eventItems.some((it) => it.kind === "in");
        const unf = r.eventItems.some((it) => it.unfunded > 0.005);
        const ty = padTop + 2;
        ctx.save();
        ctx.fillStyle = hasOut ? cssVar("--accent-rose", "#fb7185") : cssVar("--soft-green", "#34d399");
        if (unf) { ctx.strokeStyle = cssVar("--text-primary", "#fff"); ctx.lineWidth = 1.5; }
        ctx.beginPath();
        if (hasOut) { ctx.moveTo(cx - 6, ty); ctx.lineTo(cx + 6, ty); ctx.lineTo(cx, ty + 10); }
        else { ctx.moveTo(cx - 6, ty + 10); ctx.lineTo(cx + 6, ty + 10); ctx.lineTo(cx, ty); }
        ctx.closePath(); ctx.fill(); if (unf) ctx.stroke();
        if (hasOut && hasIn) { ctx.fillStyle = cssVar("--soft-green", "#34d399"); ctx.beginPath(); ctx.arc(cx, ty + 16, 3, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }

      balanceChartHitRegions.push({
        xLeft: padLeft + i * stepX,
        xRight: padLeft + (i + 1) * stepX,
        cx,
        record: r,
      });

      if (r.age % 5 === 0 || i === 0 || i === n - 1) {
        ctx.fillStyle = cssVar("--text-muted", "#94a3b8");
        ctx.font = "12.5px Pretendard, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(`${r.age}세 (${r.year})`, cx, padTop + plotH + 8);
      }
    }
  }

  // 생애 이벤트 툴팁 조각
  function eventTipHtml(r) {
    if (!r.eventItems || !r.eventItems.length) return "";
    return `<div class="tt-divider"></div>` + r.eventItems.map((it) =>
      `<div class="tt-row" style="color: ${it.kind === "in" ? "var(--soft-green)" : "var(--soft-rose)"};"><span>${it.kind === "in" ? "▲" : "▼"} ${esc(it.label)}:</span><strong>${it.kind === "in" ? "+" : "-"}${fmtKoreanMoneyHint(it.amount)}${it.unfunded > 0.005 ? ` (부족 ${fmtKoreanMoneyHint(it.unfunded)})` : ""}</strong></div>`
    ).join("");
  }

  // 차트 마우스 호버 툴팁 바인딩
  function bindChartTooltips() {
    const tooltip = document.getElementById("chartTooltip");
    const cifCanvas = document.getElementById("cifChartCanvas");
    const balCanvas = document.getElementById("balanceChartCanvas");

    function positionTooltip(e) {
      const pad = 16;
      let left = e.clientX + pad;
      let top = e.clientY + pad;
      const rect = tooltip.getBoundingClientRect();
      if (left + rect.width > window.innerWidth - 12) {
        left = e.clientX - rect.width - pad;
      }
      if (top + rect.height > window.innerHeight - 12) {
        top = e.clientY - rect.height - pad;
      }
      // 큰 글자 모드(body zoom)에서는 화면 좌표를 확대 비율로 나눠야 커서 옆에 정확히 놓입니다.
      const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
      tooltip.style.left = `${Math.max(8, left) / z}px`;
      tooltip.style.top = `${Math.max(8, top) / z}px`;
    }

    if (cifCanvas) {
      cifCanvas.addEventListener("mousemove", (e) => {
        const rect = cifCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const hit = cifChartHitRegions.find(
          (h) => mx >= h.xLeft && mx <= h.xRight
        );
        if (!hit) {
          tooltip.style.display = "none";
          return;
        }
        const r = hit.record;

        // 누적막대그래프가 아래(바닥)에서 위로 쌓이는 순서(stackKeys)와 일치시킴:
        // 바닥: 국민연금 -> 퇴직연금 DC -> IRP -> 연금저축 -> 개인연금 -> 주식투자 -> 주택연금 (맨 위)
        // 시각적으로 막대의 위에서 아래 순서(Top-to-Bottom) 또는 아래에서 위 순서 중
        // 막대에 쌓인 순서와 일치하도록 컬러 점(dot)과 함께 표시
        // 좌측 열: 월간 연금 및 현금 수입 (세전)
        const incomeItems = [
          { label: "근로소득", val: r.salary, color: ASSET_COLORS.salary },
          { label: "국민연금", val: r.np, color: ASSET_COLORS.np },
          { label: "퇴직연금 DC", val: r.dc, color: ASSET_COLORS.dc },
          { label: "IRP", val: r.irp, color: ASSET_COLORS.irp },
          { label: "연금저축", val: r.ps, color: ASSET_COLORS.ps },
          { label: "개인연금", val: r.priv, color: ASSET_COLORS.priv },
          { label: "주식(배당+매도)", val: r.stock, color: ASSET_COLORS.stock },
          { label: "ISA 만기 인출", val: r.isa, color: ASSET_COLORS.isa },
          { label: "주택연금", val: r.housingRm, color: ASSET_COLORS.housing },
        ];

        let incomeHtml = "";
        for (const item of incomeItems) {
          const v = item.val || 0;
          const opacity = v > 0.001 ? "1" : "0.45";
          incomeHtml += `
            <div class="tt-row" style="opacity: ${opacity};">
              <span><span class="color-dot" style="background: ${item.color}; vertical-align: middle; margin-right: 5px;"></span>${item.label}</span>
              <strong>${fmtKoreanMoneyHint(v)}</strong>
            </div>
          `;
        }

        // 우측 열: 세금 및 건보료 등 공제 내역 (engine.js의 taxBreakdown은 이미 월 환산 수치임)
        const tb = r.taxBreakdown || {};
        const salaryTaxMonthly = tb.salaryTax || 0;
        const dcTaxMonthly = tb.dcTotal || 0;
        const irpTaxMonthly = tb.irpTotal || 0;
        const psTaxMonthly = tb.psTotal || 0;
        const npTaxMonthly = tb.npTax || 0;
        const stockTaxMonthly = tb.stockTotal || 0;
        const privTaxMonthly = tb.privatePensionLowTax || 0;
        const nhisMonthly = r.nhis || 0;
        const propTaxMonthly = r.propertyTax || 0;
        const totalDeductionMonthly = (r.tax || 0) + nhisMonthly + propTaxMonthly;

        const isEmp = r.details && r.details.salary && r.details.salary.isEmployed;
        const nhisLabel = isEmp ? "직장건보료(보수외)" : "건보료+장기요양";

        const taxItems = [
          { label: "근로소득세", val: salaryTaxMonthly },
          { label: "국민연금 과세", val: npTaxMonthly },
          { label: "퇴직DC 세금", val: dcTaxMonthly },
          { label: "IRP 세금", val: irpTaxMonthly },
          { label: "연금저축 세금", val: psTaxMonthly },
          { label: "개인연금 세금", val: privTaxMonthly },
          { label: "주식 배당/양도세", val: stockTaxMonthly },
          { label: nhisLabel, val: nhisMonthly },
          { label: "주택 재산세", val: propTaxMonthly },
        ];

        let taxHtml = "";
        for (const item of taxItems) {
          const v = item.val || 0;
          const opacity = v > 0.001 ? "1" : "0.45";
          taxHtml += `
            <div class="tt-row" style="opacity: ${opacity}; color: #fca5a5;">
              <span>${item.label}</span>
              <strong>${v > 0.001 ? `-${fmtKoreanMoneyHint(v)}` : "0원"}</strong>
            </div>
          `;
        }

        // 과세 및 수령 로직 요약
        const irpPsSharedAnnual = ((r.irp || 0) + (r.ps || 0)) * 12;
        const limitHint = (irpPsSharedAnnual > 0.01)
          ? ` · 연금저축+IRP: 연 ${fmtKoreanMoneyHint(irpPsSharedAnnual)} (${irpPsSharedAnnual <= 15.0001 ? "1,500만원 이하 3.3~5.5% 분리과세 한도 내 ✓" : "1,500만원 초과 전액 종합/16.5% 분리과세"})`
          : "";
        const nhisDesc = isEmp ? "근로소득 직장가입자 (지역건보료 면제/보수외소득만 부과)" : "지역가입자 건보료 (소득+재산 점수제 부과)";

        tooltip.innerHTML = `
          <div class="tt-title">${r.label} 월간 현금흐름 상세 분석</div>
          <div class="tt-grid-2col">
            <div>
              <div class="tt-col-title">📥 월간 연금·현금 수입 (세전)</div>
              ${incomeHtml}
              <div class="tt-divider"></div>
              <div class="tt-row" style="font-weight: 700; color: #93c5fd;">
                <span>세전 총 CIF</span>
                <strong>${fmtKoreanMoneyHint(r.grossCif)}</strong>
              </div>
            </div>
            <div>
              <div class="tt-col-title">📤 세금 및 건보료 공제</div>
              ${taxHtml}
              <div class="tt-divider"></div>
              <div class="tt-row" style="font-weight: 700; color: #f87171;">
                <span>총 공제액</span>
                <strong>-${fmtKoreanMoneyHint(totalDeductionMonthly)}</strong>
              </div>
            </div>
          </div>
          <div class="tt-summary-box">
            <div class="tt-row" style="color: #38bdf8; font-size: 13.5px; font-weight: 800; margin-bottom: 4px;">
              <span><span class="color-dot" style="background: #ffffff; border: 2px solid #38bdf8; vertical-align: middle; margin-right: 6px;"></span>최종 세후 실수령액 (Net CIF):</span>
              <strong style="font-size: 14.5px;">${fmtKoreanMoneyHint(r.netCif)} / 월 <span style="font-size: 13px; font-weight: normal; color: #94a3b8;">(연 ${fmtKoreanMoneyHint(r.netCif * 12)})</span></strong>
            </div>
            ${r.target !== null ? `
              <div class="tt-row" style="color: #facc15; font-size: 13px;">
                <span>🎯 목표 생활비: ${fmtKoreanMoneyHint(r.target)} / 월</span>
                <strong>${r.shortfall > 0.005 ? `부족 ${fmtKoreanMoneyHint(r.shortfall)}` : "목표 달성 ✓"}</strong>
              </div>` : ""}
            ${r.fillDesc ? `<div style="font-size: 12.5px; color: #fde68a; margin-top: 2px;">⚡ 목표충족 자동인출(월평균): ${r.fillDesc}</div>` : ""}
            <div style="font-size: 12.5px; color: #cbd5e1; margin-top: 5px; line-height: 1.45; border-top: 1px dashed #475569; padding-top: 5px;">
              ℹ️ <strong>산출 로직 요약</strong>: 과세방식 [${r.chosenTaxRule}]${limitHint}<br/>
              · 건강보험: ${nhisDesc}
            </div>
          </div>
        `;
        tooltip.style.display = "block";
        positionTooltip(e);
      });

      cifCanvas.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
    }

    if (balCanvas) {
      balCanvas.addEventListener("mousemove", (e) => {
        const rect = balCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const hit = balanceChartHitRegions.find(
          (h) => mx >= h.xLeft && mx <= h.xRight
        );
        if (!hit) {
          tooltip.style.display = "none";
          return;
        }
        const r = hit.record;
        const b = r.balances;

        // 잔여 자산 누적막대그래프가 쌓이는 순서(balKeys)와 일치시킴:
        // 바닥: 퇴직DC -> IRP -> 연금저축 -> 개인연금 -> 주식투자 -> (선택 시 거주주택 맨 위)
        // 화면 막대의 위에서 아래(Top-to-Bottom) 순서로 표시
        const balList = [];
        if (showHouseInBalanceChart) {
          balList.push({ label: "거주주택 시세", val: b.house, color: ASSET_COLORS.housing });
        }
        balList.push(
          { label: "주식투자 잔액", val: b.stock, color: ASSET_COLORS.stock },
          { label: "연금저축 잔액", val: b.ps, color: ASSET_COLORS.ps },
          { label: "IRP 잔액", val: b.irp, color: ASSET_COLORS.irp },
          { label: "퇴직연금 DC 잔액", val: b.dc, color: ASSET_COLORS.dc }
        );

        let balRowsHtml = "";
        for (const item of balList) {
          const v = item.val || 0;
          const opacity = v > 0.01 ? "1" : "0.45";
          balRowsHtml += `
            <div class="tt-row" style="opacity: ${opacity};">
              <span><span class="color-dot" style="background: ${item.color}; vertical-align: middle; margin-right: 5px;"></span>${item.label}:</span>
              <strong>${fmtKoreanMoneyHint(v)}</strong>
            </div>
          `;
        }

        const houseLoanInfo = (b.rmLoan && b.rmLoan > 0.1)
          ? `<div class="tt-row" style="color: #fda4af;"><span>└ 주택연금 누적대출(부채):</span><strong>-${fmtKoreanMoneyHint(b.rmLoan)}</strong></div>
             <div class="tt-row" style="color: #ec4899;"><span>└ 주택 순가치(시세−대출):</span><strong>${fmtKoreanMoneyHint(b.houseEquity)}</strong></div>`
          : "";

        tooltip.innerHTML = `
          <div class="tt-title">${r.age}세 (${r.year}년 말) 잔여 자산 평가액 (막대 위→아래 순)</div>
          ${balRowsHtml}
          <div class="tt-divider"></div>
          <div class="tt-row" style="color: #10b981; font-size: 13px;"><span><span class="color-dot" style="background: #10b981; vertical-align: middle; margin-right: 5px;"></span>잔여 금융자산 합계:</span><strong>${fmtKoreanMoneyHint(b.financialTotal)}</strong></div>
          ${!showHouseInBalanceChart ? `<div class="tt-row" style="color: #ec4899;"><span><span class="color-dot" style="background: ${ASSET_COLORS.housing}; vertical-align: middle; margin-right: 5px;"></span>거주주택 시세:</span><strong>${fmtKoreanMoneyHint(b.house)}</strong></div>` : ""}
          ${houseLoanInfo}
          <div class="tt-divider"></div>
          <div class="tt-row" style="color: #38bdf8; font-weight: bold; font-size: 13px;"><span>순자산 (금융자산 + 주택순가치):</span><strong>${fmtKoreanMoneyHint(b.netWorth)}</strong></div>
          ${eventTipHtml(r)}
        `;
        tooltip.style.display = "block";
        positionTooltip(e);
      });

      balCanvas.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
    }
  }

  // 테이블 잔여 금융자산 셀 호버 시 구성 자산 툴팁 바인딩
  function bindTableBalanceTooltips(simResult) {
    const tooltip = document.getElementById("chartTooltip");
    if (!tooltip) return;

    function positionTooltip(e) {
      const pad = 16;
      let left = e.clientX + pad;
      let top = e.clientY + pad;
      const rect = tooltip.getBoundingClientRect();
      if (left + rect.width > window.innerWidth - 12) {
        left = e.clientX - rect.width - pad;
      }
      if (top + rect.height > window.innerHeight - 12) {
        top = e.clientY - rect.height - pad;
      }
      // 큰 글자 모드(body zoom)에서는 화면 좌표를 확대 비율로 나눠야 커서 옆에 정확히 놓입니다.
      const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
      tooltip.style.left = `${Math.max(8, left) / z}px`;
      tooltip.style.top = `${Math.max(8, top) / z}px`;
    }

    const cells = document.querySelectorAll("#simTableBody .balance-cell");
    cells.forEach((cell) => {
      const age = Number(cell.dataset.age);
      const r = simResult.yearlyRecords.find((item) => item.age === age);
      if (!r) return;
      const b = r.balances;

      cell.addEventListener("mousemove", (e) => {
        const houseLoanInfo = (b.rmLoan && b.rmLoan > 0.1)
          ? `<div class="tt-row" style="color: #fda4af;"><span>└ 주택연금 누적대출(부채):</span><strong>-${fmtKoreanMoneyHint(b.rmLoan)}</strong></div>
             <div class="tt-row" style="color: #ec4899;"><span>└ 주택 순가치(시세−대출):</span><strong>${fmtKoreanMoneyHint(b.houseEquity)}</strong></div>`
          : `<div class="tt-row" style="color: #ec4899;"><span>거주주택 시세:</span><strong>${fmtKoreanMoneyHint(b.house)}</strong></div>`;

        tooltip.innerHTML = `
          <div class="tt-title">${r.age}세 (${r.year}년 말) 잔여 금융자산 구성</div>
          <div class="tt-row"><span>퇴직연금 DC:</span><strong>${fmtKoreanMoneyHint(b.dc)}</strong></div>
          <div class="tt-row"><span>IRP:</span><strong>${fmtKoreanMoneyHint(b.irp)}</strong></div>
          <div class="tt-row"><span>연금저축:</span><strong>${fmtKoreanMoneyHint(b.ps)}</strong></div>

          <div class="tt-row"><span>주식투자액:</span><strong>${fmtKoreanMoneyHint(b.stock)}</strong></div>
          <div class="tt-divider"></div>
          <div class="tt-row" style="color: #10b981; font-size: 13px;"><span>잔여 금융자산 합계:</span><strong>${fmtKoreanMoneyHint(b.financialTotal)}</strong></div>
          ${houseLoanInfo}
          <div class="tt-divider"></div>
          <div class="tt-row" style="color: #38bdf8; font-weight: bold; font-size: 13px;"><span>순자산 (금융자산 + 주택순가치):</span><strong>${fmtKoreanMoneyHint(b.netWorth)}</strong></div>
          ${eventTipHtml(r)}
        `;
        tooltip.style.display = "block";
        positionTooltip(e);
      });

      cell.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
    });

    const deltaCells = document.querySelectorAll("#simTableBody .delta-cell");
    deltaCells.forEach((cell) => {
      const age = Number(cell.dataset.age);
      const r = simResult.yearlyRecords.find((item) => item.age === age);
      if (!r || !r.assetDelta) return;
      const d = r.assetDelta;

      const fmtDelta = (val) => {
        const sign = val > 0 ? "+" : "";
        return `${sign}${fmtKoreanMoneyHint(val)}`;
      };

      cell.addEventListener("mousemove", (e) => {
        tooltip.innerHTML = `
          <div class="tt-title">${r.age}세 (${r.year}년) 연간 자산변동(증감) 구성</div>
          <div class="tt-row"><span>퇴직연금 DC 변동:</span><strong>${fmtDelta(d.dc)}</strong></div>
          <div class="tt-row"><span>IRP 변동:</span><strong>${fmtDelta(d.irp)}</strong></div>
          <div class="tt-row"><span>연금저축 변동:</span><strong>${fmtDelta(d.ps)}</strong></div>
          <div class="tt-row"><span>주식투자액 변동:</span><strong>${fmtDelta(d.stock)}</strong></div>
          <div class="tt-divider"></div>
          <div class="tt-row" style="color: ${d.financialTotal >= 0 ? 'var(--accent-blue)' : 'var(--accent-rose)'}; font-size: 13px;"><span>금융자산 연간 순증감:</span><strong>${fmtDelta(d.financialTotal)}</strong></div>
          <div class="tt-row" style="color: #ec4899;"><span>거주주택 순가치 변동:</span><strong>${fmtDelta(d.houseEquity)}</strong></div>
          <div class="tt-row" style="color: #10b981; font-weight: bold;"><span>순자산 연간 순증감:</span><strong>${fmtDelta(d.netWorth)}</strong></div>
          <div style="margin-top: 5px; font-size: 12.5px; color: #94a3b8;">* 전년 기말(또는 초기) 대비 당해 연도 기말 잔액의 증감액입니다.</div>
        `;
        tooltip.style.display = "block";
        positionTooltip(e);
      });

      cell.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
    });

    // 각 CIF 셀 호버 시 계산 과정 및 (주식/연금) 배당액·매도액 상세 툴팁 바인딩
    const cifCells = document.querySelectorAll("#simTableBody .cif-cell");
    cifCells.forEach((cell) => {
      const age = Number(cell.dataset.age);
      const assetKey = cell.dataset.asset;
      const r = simResult.yearlyRecords.find((item) => item.age === age);
      if (!r || !r.details) return;

      const d = r.details;
      cell.addEventListener("mousemove", (e) => {
        let contentHtml = "";

        if (assetKey === "isa") {
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) ISA 만기 정산 상세</div>
            <div class="tt-row"><span>현금 인출(월평균):</span><strong>${fmtKoreanMoneyHint(r.isa)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row"><span>├ 연금저축 이전액(연):</span><strong>${fmtKoreanMoneyHint(r.isaTransfer)}</strong></div>
            <div class="tt-row"><span>├ 만기 이익 과세(연):</span><strong>-${fmtKoreanMoneyHint(r.isaTax)}</strong></div>
            <div class="tt-row"><span>├ 이전 추가 세액공제(연):</span><strong>${fmtKoreanMoneyHint(r.isaCredit)}</strong></div>
            <div class="tt-row"><span>└ 기말 ISA 잔액:</span><strong>${fmtKoreanMoneyHint(r.balances.isa)}</strong></div>
            <div style="font-size: 12.5px; color: #94a3b8; margin-top: 5px; line-height: 1.4;">
              * 만기 때만 인출·이전이 일어납니다. 이익 중 비과세 한도 초과분에 9.9% 분리과세, 이전액의 10%(연 최대 300만원) 세액공제(그 해 소득세 한도 내).
            </div>`;
        } else if (assetKey === "salary") {
          const sd = d.salary;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 근로소득(급여) 계산 상세</div>
            <div class="tt-row"><span>월 세전 급여:</span><strong>${fmtKoreanMoneyHint(sd.grossMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row" style="color: #fda4af;"><span>├ 4대보험 공제:</span><strong>-${fmtKoreanMoneyHint(sd.fourMajorMonthly)} / 월</strong></div>
            <div class="tt-row" style="color: #fda4af;"><span>├ 소득세·지방소득세:</span><strong>-${fmtKoreanMoneyHint(sd.taxMonthly)} / 월</strong></div>
            <div class="tt-row" style="color: #38bdf8; font-weight: 800;"><span>└ 세후 실수령액(Net):</span><strong>${fmtKoreanMoneyHint(sd.netMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
              * 근로 기간: <b>${sd.startAge}세부터 ${sd.workYears}년 동안</b> 재직<br/>
              * 직장가입자 건강보험(3.545%+장기요양)이 적용되어 지역건보료가 부과되지 않습니다.
            </div>
          `;
        } else if (assetKey === "stock") {
          const sd = d.stock;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 주식투자 CIF 계산 과정</div>
            <div class="tt-row"><span>월간 총 CIF:</span><strong>${fmtKoreanMoneyHint(sd.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row" style="color: #f59e0b;"><span>├ 배당금 수령액:</span><strong>${fmtKoreanMoneyHint(sd.divMonthly)} / 월</strong></div>
            <div class="tt-row" style="color: #38bdf8;"><span>└ 주식 매도 인출액:</span><strong>${fmtKoreanMoneyHint(sd.sellMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
              * 인출 모드: <b>${sd.isAuto ? "목표 생활비 자동조절 (부족분 매도)" : sd.sellMode === "fixed" ? "매월 정액 매도" : sd.sellMode === "rate" ? "연 정률 매도" : "배당금만 수령"}</b><br/>
              * 연간 기준: 배당 ${fmtKoreanMoneyHint(sd.divMonthly * 12)}, 매도 ${fmtKoreanMoneyHint(sd.sellMonthly * 12)}
            </div>
          `;
        } else if (assetKey === "dc") {
          const ad = d.dc;
          const limitStr = ad.annualLimit === Infinity ? "무제한 (11년차 이상)" : `${fmtKoreanMoneyHint(ad.annualLimit)} / 년`;
          const divPart = `<div class="tt-row" style="color: #f59e0b;"><span>├ 배당/이자수익:</span><strong>${fmtKoreanMoneyHint(ad.divMonthly || 0)} / 월</strong></div>`;
          const sellPart = `<div class="tt-row" style="color: #38bdf8;"><span>├ 원금/지분 인출(매도)액:</span><strong>${fmtKoreanMoneyHint(ad.sellMonthly || Math.max(0, ad.totalMonthly - (ad.divMonthly || 0)))} / 월</strong></div>`;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 퇴직연금 DC CIF 계산 과정</div>
            <div class="tt-row"><span>월간 총 CIF:</span><strong>${fmtKoreanMoneyHint(ad.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row" style="color: #a5f3fc; font-size: 12.5px;"><span>구성 비중:</span><span>성장형 ${ad.growthRatio || 60}% (${ad.growthReturnRate || 5.0}%) / 배당형 ${ad.dividendRatio || 40}% (${ad.dividendReturnRate || 3.5}%)</span></div>
            ${divPart}
            ${sellPart}
            <div class="tt-row"><span>├ 연초 평가액:</span><strong>${fmtKoreanMoneyHint(ad.startBal)}</strong></div>
            <div class="tt-row" style="color: #10b981;"><span>├ 연간 수령한도:</span><strong>${limitStr}</strong></div>
            ${ad.capAnnualLimit
              ? `<div class="tt-row" style="color: #67e8f9; font-size: 12.5px;"><span>├ 사적연금 절세 한도:</span><strong>연금저축+IRP 합산 연 1,500만원(월 125만원) 캡 적용</strong></div>
                 <div class="tt-row" style="color: #a7f3d0; font-size: 12.5px;"><span>├ 당해년 합산 인출액:</span><strong>월 ${fmtKoreanMoneyHint(ad.sharedMonthlyTotal || ad.totalMonthly)} (연 ${fmtKoreanMoneyHint(ad.sharedAnnualTotal || ad.totalMonthly * 12)} / 1,500만원)</strong></div>`
              : ""
            }
            ${ad.isAuto
              ? `<div class="tt-row" style="color: #facc15;"><span>└ 목표 생활비 자동인출:</span><strong>${fmtKoreanMoneyHint(ad.fillMonthly)} / 월</strong></div>`
              : `<div class="tt-row" style="color: #38bdf8;"><span>└ 직접 설정 인출액:</span><strong>${fmtKoreanMoneyHint(ad.manualMonthly)} / 월 (${ad.mode === "period" ? "기간분할" : ad.mode === "fixed" ? "월정액" : ad.mode === "rate" ? "연정률" : "수익만"})</strong></div>`
            }
            <div class="tt-divider"></div>
            <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
              * 연간 인출 합계: <b>${fmtKoreanMoneyHint(ad.totalMonthly * 12)} / 년</b>
            </div>
          `;
        } else if (assetKey === "irp") {
          const ad = d.irp;
          const limitStr = ad.annualLimit === Infinity ? "무제한 (11년차 이상)" : `${fmtKoreanMoneyHint(ad.annualLimit)} / 년`;
          const divPart = ad.divMonthly > 0 ? `<div class="tt-row" style="color: #f59e0b;"><span>├ 운용 배당/이자수익:</span><strong>${fmtKoreanMoneyHint(ad.divMonthly)} / 월</strong></div>` : "";
          const sellPart = `<div class="tt-row" style="color: #38bdf8;"><span>├ 원금/지분 인출(매도)액:</span><strong>${fmtKoreanMoneyHint(Math.max(0, ad.totalMonthly - ad.divMonthly))} / 월</strong></div>`;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) IRP CIF 계산 과정</div>
            <div class="tt-row"><span>월간 총 CIF:</span><strong>${fmtKoreanMoneyHint(ad.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            ${divPart}
            ${sellPart}
            <div class="tt-row"><span>├ 연초 평가액:</span><strong>${fmtKoreanMoneyHint(ad.startBal)}</strong></div>
            <div class="tt-row" style="color: #10b981;"><span>├ 연간 수령한도:</span><strong>${limitStr}</strong></div>
            ${ad.capAnnualLimit
              ? `<div class="tt-row" style="color: #67e8f9; font-size: 12.5px;"><span>├ 사적연금 절세 한도:</span><strong>연금저축+IRP 합산 연 1,500만원(월 125만원) 캡 적용</strong></div>
                 <div class="tt-row" style="color: #a7f3d0; font-size: 12.5px;"><span>├ 당해년 합산 인출액:</span><strong>월 ${fmtKoreanMoneyHint(ad.sharedMonthlyTotal || ad.totalMonthly)} (연 ${fmtKoreanMoneyHint(ad.sharedAnnualTotal || ad.totalMonthly * 12)} / 1,500만원)</strong></div>`
              : ""
            }
            ${ad.isAuto
              ? `<div class="tt-row" style="color: #facc15;"><span>└ 목표 생활비 자동인출:</span><strong>${fmtKoreanMoneyHint(ad.fillMonthly)} / 월</strong></div>`
              : `<div class="tt-row" style="color: #38bdf8;"><span>└ 직접 설정 인출액:</span><strong>${fmtKoreanMoneyHint(ad.manualMonthly)} / 월 (${ad.mode === "period" ? "기간분할" : ad.mode === "fixed" ? "월정액" : ad.mode === "rate" ? "연정률" : "수익만"})</strong></div>`
            }
            <div class="tt-divider"></div>
            <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
              * 연간 인출 합계: <b>${fmtKoreanMoneyHint(ad.totalMonthly * 12)} / 년</b>
            </div>
          `;
        } else if (assetKey === "ps") {
          const ad = d.ps;
          const limitStr = ad.annualLimit === Infinity ? "무제한 (11년차 이상)" : `${fmtKoreanMoneyHint(ad.annualLimit)} / 년`;
          const divPart = `<div class="tt-row" style="color: #f59e0b;"><span>├ 배당/이자수익:</span><strong>${fmtKoreanMoneyHint(ad.divMonthly || 0)} / 월</strong></div>`;
          const sellPart = `<div class="tt-row" style="color: #38bdf8;"><span>├ 원금/지분 인출(매도)액:</span><strong>${fmtKoreanMoneyHint(ad.sellMonthly || Math.max(0, ad.totalMonthly - (ad.divMonthly || 0)))} / 월</strong></div>`;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 연금저축 CIF 계산 과정</div>
            <div class="tt-row"><span>월간 총 CIF:</span><strong>${fmtKoreanMoneyHint(ad.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row" style="color: #ddd6fe; font-size: 12.5px;"><span>구성 비중:</span><span>성장형 ${ad.growthRatio || 60}% (${ad.growthReturnRate || 5.0}%) / 배당형 ${ad.dividendRatio || 40}% (${ad.dividendReturnRate || 3.5}%)</span></div>
            ${divPart}
            ${sellPart}
            <div class="tt-row"><span>├ 연초 평가액:</span><strong>${fmtKoreanMoneyHint(ad.startBal)}</strong></div>
            <div class="tt-row" style="color: #10b981;"><span>├ 연간 수령한도:</span><strong>${limitStr}</strong></div>
            ${ad.capAnnualLimit
              ? `<div class="tt-row" style="color: #67e8f9; font-size: 12.5px;"><span>├ 사적연금 절세 한도:</span><strong>연금저축+IRP 합산 연 1,500만원(월 125만원) 캡 적용</strong></div>
                 <div class="tt-row" style="color: #a7f3d0; font-size: 12.5px;"><span>├ 당해년 합산 인출액:</span><strong>월 ${fmtKoreanMoneyHint(ad.sharedMonthlyTotal || ad.totalMonthly)} (연 ${fmtKoreanMoneyHint(ad.sharedAnnualTotal || ad.totalMonthly * 12)} / 1,500만원)</strong></div>`
              : ""
            }
            ${ad.isAuto
              ? `<div class="tt-row" style="color: #facc15;"><span>└ 목표 생활비 자동인출:</span><strong>${fmtKoreanMoneyHint(ad.fillMonthly)} / 월</strong></div>`
              : `<div class="tt-row" style="color: #38bdf8;"><span>└ 직접 설정 인출액:</span><strong>${fmtKoreanMoneyHint(ad.manualMonthly)} / 월 (${ad.mode === "period" ? "기간분할" : ad.mode === "fixed" ? "월정액" : ad.mode === "rate" ? "연정률" : "수익만"})</strong></div>`
            }
            <div class="tt-divider"></div>
            <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
              * 연간 인출 합계: <b>${fmtKoreanMoneyHint(ad.totalMonthly * 12)} / 년</b>
            </div>
          `;
        } else if (assetKey === "priv") {
          const ad = d.priv;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 개인연금 CIF 산정 상세</div>
            <div class="tt-row"><span>월간 확정 수령액:</span><strong>${fmtKoreanMoneyHint(ad.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row"><span>├ 수령 개시 나이:</span><strong>${ad.startAge}세</strong></div>
            <div class="tt-row"><span>├ 확정 수령 기간:</span><strong>${ad.payoutYears}년 동안</strong></div>
            <div class="tt-row"><span>├ 약정 월 수령액:</span><strong>${fmtKoreanMoneyHint(ad.monthlyPayout)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
              * ${ad.isTaxFree ? "10년 이상 유지 비과세 연금보험 (세금·건보료 완전 제외)" : "일반 과세 연금보험"}<br/>
              * 연간 확정 수령액: <b>${fmtKoreanMoneyHint(ad.totalMonthly * 12)} / 년</b>
            </div>
          `;
        } else if (assetKey === "np") {
          const ad = d.np;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 국민연금 수령액 산정 과정</div>
            <div class="tt-row"><span>월간 수령액:</span><strong>${fmtKoreanMoneyHint(ad.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row"><span>├ 기준 개시나이:</span><strong>65세 (설정 개시: ${ad.startAge}세)</strong></div>
            <div class="tt-row"><span>├ 기준 월 예상액:</span><strong>${fmtKoreanMoneyHint(ad.baseAmount)} / 월</strong></div>
            <div style="font-size: 12.5px; color: #94a3b8; margin-top: 5px; line-height: 1.4;">
              * 조기/연기 규칙 및 매년 물가상승률이 누적 반영된 실수령 예상액입니다.
            </div>
          `;
        } else if (assetKey === "housingRm") {
          const ad = d.housingRm;
          contentHtml = `
            <div class="tt-title">${r.age}세 (${r.year}년) 주택연금 CIF 산정 과정</div>
            <div class="tt-row"><span>월간 수령액:</span><strong>${fmtKoreanMoneyHint(ad.totalMonthly)} / 월</strong></div>
            <div class="tt-divider"></div>
            <div class="tt-row"><span>├ 가입 여부:</span><strong>${ad.useRm ? `가입 (${ad.startAge}세 개시)` : "미가입"}</strong></div>
            <div style="font-size: 12.5px; color: #94a3b8; margin-top: 5px; line-height: 1.4;">
              * 한국주택금융공사(HF) 지급률표 기준 종신정액 수령액 (비과세 현금흐름)
            </div>
          `;
        }

        tooltip.innerHTML = contentHtml;
        tooltip.style.display = "block";
        positionTooltip(e);
      });

      cell.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
    });

    // 세금 셀 호버 시 어떤 CIF에서 세금이 어떻게 부과되었는지 상세 breakdown 툴팁 바인딩
    const taxCells = document.querySelectorAll("#simTableBody .tax-cell");
    taxCells.forEach((cell) => {
      const age = Number(cell.dataset.age);
      const r = simResult.yearlyRecords.find((item) => item.age === age);
      if (!r) return;

      const tb = r.taxBreakdown || {};
      cell.addEventListener("mousemove", (e) => {
        const fmtPart = (val) => val > 0.0001 ? fmtKoreanMoneyHint(val) : "0원";
        const fmtAnn = (val) => val > 0.0001 ? fmtKoreanMoneyHint(val * 12) : "0원";

        tooltip.innerHTML = `
          <div class="tt-title">${r.age}세 (${r.year}년) 세금 세부 부과 내역</div>
          <div class="tt-row" style="color: #fda4af; font-size: 13px;"><span>월간 총 세금:</span><strong>-${fmtKoreanMoneyHint(r.tax)} / 월</strong></div>
          <div class="tt-row" style="color: #94a3b8; font-size: 12.5px;"><span>└ 연간 환산 총 세액:</span><strong>-${fmtKoreanMoneyHint(r.tax * 12)} / 년</strong></div>
          <div class="tt-divider"></div>
          <div style="font-size: 13px; font-weight: 700; color: #cbd5e1; margin-bottom: 4px;">[원천별 세금 부과 내역 (월 기준 / 연 환산)]</div>
          
          <div class="tt-row" style="opacity: ${(tb.salaryTax || 0) > 0.0001 ? "1" : "0.5"}; color: #5eead4;">
            <span>├ 근로소득세 (근로소득공제·세액공제 반영):</span>
            <strong>${fmtPart(tb.salaryTax || 0)} (${fmtAnn(tb.salaryTax || 0)})</strong>
          </div>

          <div class="tt-row" style="opacity: ${tb.npTax > 0.0001 ? "1" : "0.5"};">
            <span>├ 국민연금 소득세 (공적연금소득공제 반영):</span>
            <strong>${fmtPart(tb.npTax)} (${fmtAnn(tb.npTax)})</strong>
          </div>

          <div class="tt-row" style="opacity: ${tb.dcTotal > 0.0001 ? "1" : "0.5"};">
            <span>├ 퇴직연금 DC (퇴직소득세 ${tb.dcPenalty > 0 ? "+한도초과16.5%" : "감면적용"}):</span>
            <strong>${fmtPart(tb.dcTotal)} (${fmtAnn(tb.dcTotal)})</strong>
          </div>

          <div class="tt-row" style="opacity: ${tb.irpTotal > 0.0001 ? "1" : "0.5"};">
            <span>├ IRP (퇴직소득세 ${tb.irpPenalty > 0 ? "+한도초과16.5%" : "감면적용"}):</span>
            <strong>${fmtPart(tb.irpTotal)} (${fmtAnn(tb.irpTotal)})</strong>
          </div>

          <div class="tt-row" style="opacity: ${tb.psTotal > 0.0001 ? "1" : "0.5"};">
            <span>├ 연금저축 (${r.chosenTaxRule}):</span>
            <strong>${fmtPart(tb.psTotal)} (${fmtAnn(tb.psTotal)})</strong>
          </div>

          <div class="tt-row" style="opacity: ${tb.stockTotal > 0.0001 ? "1" : "0.5"};">
            <span>├ 주식투자 (배당소득세 15.4% ${tb.stockCapGainTax > 0 ? "+해외양도세22%" : ""}):</span>
            <strong>${fmtPart(tb.stockTotal)} (${fmtAnn(tb.stockTotal)})</strong>
          </div>

          <div class="tt-row" style="opacity: 0.5;">
            <span>├ 개인연금:</span>
            <strong>0원 (10년 이상 비과세)</strong>
          </div>

          <div class="tt-row" style="opacity: 0.5;">
            <span>└ 거주주택(주택연금):</span>
            <strong>0원 (대출 역모기지 비과세)</strong>
          </div>

          <div class="tt-divider"></div>
          <div style="font-size: 12.5px; color: #94a3b8; line-height: 1.4;">
            * 사적연금 과세 판정: <b>${r.chosenTaxRule}</b><br/>
            ${r.taxSavedAnnual > 0.001 ? `* 분리/종합 자동비교로 연간 <b>${fmtKoreanMoneyHint(r.taxSavedAnnual)}</b> 절세됨` : ""}
          </div>
        `;
        tooltip.style.display = "block";
        positionTooltip(e);
      });

      cell.addEventListener("mouseleave", () => {
        tooltip.style.display = "none";
      });
    });
  }

  // =========================================================================
  // 전체 시뮬레이션 재계산 및 화면 갱신
  // =========================================================================

  let renderRafId = null;
  // ---- 생애 이벤트 패널 ----
  const EVENT_PRESETS = [
    { label: "자녀 결혼 지원", kind: "out", amount: 100, age: 60 },
    { label: "자녀 교육·학자금", kind: "out", amount: 50, age: 55 },
    { label: "주택 수리·리모델링", kind: "out", amount: 30, age: 65 },
    { label: "자동차 교체", kind: "out", amount: 40, age: 62 },
    { label: "큰 의료비(일시)", kind: "out", amount: 20, age: 78 },
    { label: "퇴직금·보험 일시금", kind: "in", amount: 100, age: 60 },
    { label: "상속·증여 수령", kind: "in", amount: 200, age: 65 },
    { label: "주택 매각 순수령액", kind: "in", amount: 300, age: 75 },
    // 반복(연 단위) 템플릿: years 동안 매년 같은 금액. fixed는 물가 연동 없이 명목 고정(대출 원리금)
    { label: "주택담보대출 원리금 상환(연)", kind: "out", amount: 15, age: 55, years: 10, fixed: true },
    { label: "자녀 교육비(연)", kind: "out", amount: 10, age: 55, years: 4 },
    { label: "부모 돌봄·부양비(연)", kind: "out", amount: 12, age: 60, years: 10 },
    // 의료·돌봄: 보험료는 해마다 오르므로 growth(%) 사용. 금액은 예시이며 직접 바꾸세요
    { label: "실손·간병보험료(연, 연 5% 인상)", kind: "out", amount: 1.8, age: 55, years: 40, growth: 5 },
    { label: "장기요양·돌봄 본인부담(연)", kind: "out", amount: 18, age: 82, years: 5 },
  ];

  // ---- 기초연금 패널 ----
  // 현재 설정으로 시뮬레이션해 시작 나이 시점의 국민연금·기타 연금소득·금융재산·주택을 읽고, 기초연금 모의판정(basic.js)으로 월 수령액을 구합니다.
  function estimateBasicPension(bp) {
    const B = window.SimulatorBasicPension;
    return B && B.estimateFromState ? B.estimateFromState(window.SimulatorEngine, currentState, bp.startAge) : null;
  }

  function renderBasicPensionPanel() {
    const box = document.getElementById("basicPensionContainer");
    if (!box) return;
    if (!currentState.basicPension) currentState.basicPension = window.SimulatorEngine.createDefaultState().basicPension;
    const bp = currentState.basicPension;
    box.textContent = "";
    const done = () => { recalculateAndRender(); scheduleAutoSave(); };
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const num = (label, val, min, max, step, on) => {
      const w = mk("label", "ph-field");
      w.appendChild(mk("span", null, label));
      const i = document.createElement("input");
      i.type = "number"; i.className = "num-input"; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(val);
      i.addEventListener("input", () => { const v = Number(i.value); if (Number.isFinite(v)) on(Math.max(min, Math.min(max, v))); });
      w.appendChild(i);
      return w;
    };
    const cb = mk("label", "ev-fixed");
    const chk = document.createElement("input");
    chk.type = "checkbox"; chk.checked = !!bp.enabled;
    chk.addEventListener("change", () => { bp.enabled = chk.checked; renderBasicPensionPanel(); done(); });
    cb.appendChild(chk); cb.appendChild(document.createTextNode(" 기초연금을 받는다"));
    box.appendChild(cb);
    if (!bp.enabled) {
      box.appendChild(mk("div", "hint", "켜면 시작 나이부터 월 수령액을 현금흐름에 더합니다(비과세). 수급 가능성은 기초연금 모의판정으로 먼저 확인하거나, 켠 뒤 '자동 판정으로 채우기'를 쓰세요."));
      const a = mk("a", null, "→ 기초연금 모의판정 페이지");
      a.href = "basic-pension.html";
      box.appendChild(a);
      return;
    }
    const g = mk("div", "ph-row");
    g.appendChild(num("수급 시작 나이", bp.startAge, 65, 100, 1, (v) => { bp.startAge = Math.round(v); done(); }));
    g.appendChild(num("월 수령액(백만원, 현재가치)", bp.monthly, 0, 2, 0.01, (v) => { bp.monthly = v; done(); }));
    box.appendChild(g);
    const lk = mk("label", "ev-fixed");
    const c2 = document.createElement("input");
    c2.type = "checkbox"; c2.checked = bp.linkToInflation !== false;
    c2.addEventListener("change", () => { bp.linkToInflation = c2.checked; done(); });
    lk.appendChild(c2); lk.appendChild(document.createTextNode(" 물가에 연동"));
    box.appendChild(lk);
    const out = mk("div", "hint");
    const btn = mk("button", "btn", "🔍 자동 판정으로 채우기");
    btn.type = "button";
    btn.addEventListener("click", () => {
      const est = estimateBasicPension(bp);
      if (!est) { out.textContent = "판정할 수 없습니다(시작 나이가 시뮬레이션 기간 밖)."; return; }
      const r = est.res;
      if (!r.eligible) {
        out.textContent = `${est.age}세 시점 소득인정액 월 ${r.recognized.toFixed(0)}만원이 선정기준액 ${r.limit}만원을 넘어 수급 대상이 아닌 것으로 추정됩니다. 월 수령액을 0으로 두고 끄세요.`;
        return;
      }
      const lo = r.monthlyMin, hi = r.monthlyMax;
      bp.monthly = Math.round(lo * 100) / 10000; // 연계감액 가능성이 있으면 보수적으로 하한을 채움(만원 → 백만원)
      out.textContent = `${est.age}세 시점 소득인정액 월 ${r.recognized.toFixed(0)}만원(선정기준액 ${r.limit}만원 이하) → 수급 대상으로 추정. 월 ${lo.toFixed(1)}${hi !== lo ? "~" + hi.toFixed(1) : ""}만원 중 ${r.linkRisk ? "연계감액 가능성이 있어 하한" : "금액"}(${(bp.monthly * 100).toFixed(1)}만원)을 채웠습니다.`;
      renderBasicPensionPanel();
      const hint = document.getElementById("basicPensionContainer").querySelector(".bp-est");
      if (hint) hint.textContent = out.textContent;
      done();
    });
    box.appendChild(btn);
    const note = mk("div", "hint bp-est", "수급 여부는 시작 시점의 소득·재산으로 한 번만 판단하며, 이후 자산이 줄어도 계속 받는 것으로 계산합니다.");
    box.appendChild(note);
    box.appendChild(mk("div", "hint", "기초연금은 비과세이고 건강보험료 소득에 반영되지 않습니다. 선정기준액 등 기준값은 법령·제도 기준 표의 '기초연금' 항목을 확인하세요."));
  }

  // ---- 건강보험 임의계속가입 패널 ----
  function renderNhisContinuePanel() {
    const box = document.getElementById("nhisContinueContainer");
    if (!box) return;
    if (!currentState.nhisContinue) currentState.nhisContinue = window.SimulatorEngine.createDefaultState().nhisContinue;
    const nc = currentState.nhisContinue;
    box.textContent = "";
    const done = () => { recalculateAndRender(); scheduleAutoSave(); };
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const num = (label, val, min, max, step, on) => {
      const w = mk("label", "ph-field");
      w.appendChild(mk("span", null, label));
      const i = document.createElement("input");
      i.type = "number"; i.className = "num-input"; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(val);
      i.addEventListener("input", () => { const v = Number(i.value); if (Number.isFinite(v)) on(Math.max(min, Math.min(max, v))); });
      w.appendChild(i);
      return w;
    };
    const cb = document.createElement("label");
    cb.className = "ev-fixed";
    const chk = document.createElement("input");
    chk.type = "checkbox"; chk.checked = !!nc.enabled;
    chk.addEventListener("change", () => { nc.enabled = chk.checked; renderNhisContinuePanel(); done(); });
    cb.appendChild(chk); cb.appendChild(document.createTextNode(" 퇴직 후 36개월은 임의계속가입 보험료로 계산"));
    box.appendChild(cb);
    if (!nc.enabled) {
      box.appendChild(mk("div", "hint", "끄면 퇴직 직후부터 지역가입자 보험료로 계산합니다. 켜면 퇴직 후 36개월 동안 퇴직 전 평균 보수월액 기준 보험료를 냅니다. 어느 쪽이 유리한지는 퇴직 후 건강보험 페이지에서 먼저 비교해 보세요(신청은 첫 지역보험료 고지서 납부기한에서 2개월 안에)."));
      const a = mk("a", null, "→ 퇴직 후 건강보험 비교 페이지");
      a.href = "nhis.html";
      box.appendChild(a);
      return;
    }
    const g = mk("div", "ph-row");
    g.appendChild(num("퇴직(가입 시작) 나이", nc.startAge, 20, 100, 1, (v) => { nc.startAge = Math.round(v); done(); }));
    g.appendChild(num("시작 월(0=해 초)", nc.startMonth, 0, 11, 1, (v) => { nc.startMonth = Math.round(v); done(); }));
    g.appendChild(num("퇴직 전 평균 보수월액(백만원)", nc.monthlyAvgWage, 0, 30, 0.1, (v) => { nc.monthlyAvgWage = v; done(); }));
    const sel = mk("label", "ph-field");
    sel.appendChild(mk("span", null, "본인 부담 비율"));
    const s2 = document.createElement("select");
    s2.className = "select-input";
    s2.innerHTML = '<option value="50">50% (직장 때 본인 몫)</option><option value="100">100% (전액 본인)</option>';
    s2.value = Number(nc.burdenPct) >= 75 ? "100" : "50";
    s2.addEventListener("change", () => { nc.burdenPct = Number(s2.value); done(); });
    sel.appendChild(s2);
    g.appendChild(sel);
    box.appendChild(g);
    box.appendChild(mk("div", "hint", "임의계속 보험료의 본인 부담 비율은 공단 안내에서 확정하지 못해 50%와 100% 중 고르게 했습니다. 직장 근무 중에는 직장 4대보험이 적용되어 이 설정과 무관하며, 36개월이 끝나면 지역가입자 보험료로 돌아갑니다. 자격(퇴직 전 18개월 중 직장가입 통산 1년 이상)과 신청 기한은 직접 확인하세요."));
  }

  // ---- 실업급여(구직급여) 패널 ----
  function renderUnemploymentPanel() {
    const box = document.getElementById("unemploymentContainer");
    if (!box) return;
    if (!currentState.unemployment) currentState.unemployment = window.SimulatorEngine.createDefaultState().unemployment;
    const un = currentState.unemployment;
    box.textContent = "";
    const done = () => { recalculateAndRender(); scheduleAutoSave(); };
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const num = (label, val, min, max, step, on) => {
      const w = mk("label", "ph-field");
      w.appendChild(mk("span", null, label));
      const i = document.createElement("input");
      i.type = "number"; i.className = "num-input"; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(val);
      i.addEventListener("input", () => { const v = Number(i.value); if (Number.isFinite(v)) on(Math.max(min, Math.min(max, v))); });
      w.appendChild(i);
      return w;
    };
    const check = (label, on, cb) => {
      const w = mk("label", "ev-fixed");
      const i = document.createElement("input");
      i.type = "checkbox"; i.checked = !!on;
      i.addEventListener("change", () => cb(i.checked));
      w.appendChild(i); w.appendChild(document.createTextNode(" " + label));
      return w;
    };
    box.appendChild(check("퇴직 후 실업급여(구직급여)를 받는다", un.enabled, (v) => { un.enabled = v; renderUnemploymentPanel(); done(); }));
    if (!un.enabled) {
      box.appendChild(mk("div", "hint", "정년퇴직 등 비자발적 이직이면 퇴직 후 소정급여일수 동안 평균임금의 60%를 받을 수 있습니다(1일 상·하한은 이직 연도 기준, 2026년 상한 68,100원·하한 66,048원). 비과세이며 건강보험료 소득에 반영되지 않습니다. 자발적 퇴사는 원칙적으로 대상이 아닙니다."));
      return;
    }
    const g1 = mk("div", "ph-row");
    g1.appendChild(num("퇴직(수급 시작) 나이", un.startAge, 20, 100, 1, (v) => { un.startAge = Math.round(v); renderUnemploymentPanel(); done(); }));
    g1.appendChild(num("수급 시작 월(0=해 초)", un.startMonth, 0, 11, 1, (v) => { un.startMonth = Math.round(v); done(); }));
    g1.appendChild(num("퇴직 전 3개월 평균 월 임금(백만원)", un.monthlyAvgWage, 0, 30, 0.1, (v) => { un.monthlyAvgWage = v; renderUnemploymentPanel(); done(); }));
    g1.appendChild(num("피보험기간(년)", un.insuredYears, 0, 45, 1, (v) => { un.insuredYears = v; renderUnemploymentPanel(); done(); }));
    box.appendChild(g1);
    box.appendChild(check("수급 자격 충족(비자발적 이직, 구직활동)", un.eligible !== false, (v) => { un.eligible = v; renderUnemploymentPanel(); done(); }));
    const g2 = mk("div", "ph-row");
    g2.appendChild(num("수급 중 재취업까지 개월(0=끝까지 수급)", un.reemployMonths, 0, 11, 1, (v) => { un.reemployMonths = Math.round(v); renderUnemploymentPanel(); done(); }));
    box.appendChild(g2);
    const plan = window.SimulatorEngine._internal.planUnemployment(un, Number(currentState.meta.currentAge), Number(currentState.meta.baseYear));
    let msg = "";
    if (!plan) msg = "";
    else if (!plan.eligible) msg = "수급 자격이 없는 것으로 계산합니다(피보험기간 180일 미만 또는 자격 미충족).";
    else {
      const capTxt = plan.capped === "upper" ? " (상한 적용)" : plan.capped === "lower" ? " (하한 적용)" : "";
      const won = (v) => Math.round(v * 1e6).toLocaleString("ko-KR");
      msg = `${plan.year}년 이직 기준(1일 상한 ${won(plan.upper)}원·하한 ${won(plan.lower)}원${plan.limitsPartial ? ", 상한 미확정" : ""}). ` +
        `1일 ${Math.round(plan.daily * 1e6).toLocaleString("ko-KR")}원${capTxt} × 소정급여일수 ${plan.days}일 = 총 약 ${(plan.total).toFixed(1)}백만원(월 약 ${(plan.daily * 30 * 100).toFixed(0)}만원).` +
        (plan.early > 0 ? (plan.lump > 0 ? ` 조기 재취업수당 약 ${plan.lump.toFixed(1)}백만원 포함.` : " 소정급여일수의 절반 미만이 남아 조기 재취업수당은 없습니다.") : "");
      if (plan.startIdx < 0) msg += " ⚠️ 수급 시작이 시뮬레이션 시작 나이보다 앞서 일부는 반영되지 않습니다.";
    }
    if (msg) box.appendChild(mk("div", "hint", msg + " 대기기간·구직활동 인정 등 절차는 반영하지 않고 월 30일 단위로 지급합니다."));
  }

  // ---- 배우자(부부 합산) 패널 ----
  function renderSpousePanel() {
    const box = document.getElementById("spouseContainer");
    if (!box) return;
    if (!currentState.spouse) currentState.spouse = window.SimulatorEngine.createDefaultState().spouse;
    const sp = currentState.spouse;
    if (!sp.np) sp.np = {};
    if (!sp.work) sp.work = {};
    box.textContent = "";
    const done = () => { recalculateAndRender(); scheduleAutoSave(); };
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const num = (label, val, min, max, step, on) => {
      const w = mk("label", "ph-field");
      w.appendChild(mk("span", null, label));
      const i = document.createElement("input");
      i.type = "number"; i.className = "num-input"; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(val);
      i.addEventListener("input", () => { const v = Number(i.value); if (Number.isFinite(v)) on(Math.max(min, Math.min(max, v))); });
      w.appendChild(i);
      return w;
    };
    const check = (label, on, cb) => {
      const w = mk("label", "ev-fixed");
      const i = document.createElement("input");
      i.type = "checkbox"; i.checked = !!on;
      i.addEventListener("change", () => cb(i.checked));
      w.appendChild(i); w.appendChild(document.createTextNode(" " + label));
      return w;
    };

    box.appendChild(check("배우자 정보를 포함해 부부 합산으로 계산", sp.enabled, (v) => { sp.enabled = v; renderSpousePanel(); done(); }));
    if (!sp.enabled) {
      box.appendChild(mk("div", "hint", "켜면 배우자의 국민연금·근로소득과 그에 따른 세금·건강보험(배우자가 직장가입자이면 본인이 피부양자가 되어 건강보험료가 0원이 될 수 있음)을 가계 현금흐름에 더합니다. 배우자 자산(계좌·주택)은 입력하지 않으며 본인 자산에 합쳐 넣어 주세요."));
      return;
    }
    const g1 = mk("div", "ph-row");
    g1.appendChild(num("배우자 나이 − 본인 나이", sp.ageDiff, -20, 20, 1, (v) => { sp.ageDiff = Math.round(v); done(); }));
    const sel = mk("label", "ph-field");
    sel.appendChild(mk("span", null, "배우자 건강보험(직장 근무 아닐 때)"));
    const s2 = document.createElement("select");
    s2.className = "select-input";
    s2.innerHTML = '<option value="regional">지역가입자 세대원</option><option value="dependent">자녀 등의 피부양자(0원)</option>';
    s2.value = sp.nhisMode === "dependent" ? "dependent" : "regional";
    s2.addEventListener("change", () => { sp.nhisMode = s2.value; done(); });
    sel.appendChild(s2);
    g1.appendChild(sel);
    box.appendChild(g1);

    box.appendChild(mk("div", "ph-title", "배우자 국민연금"));
    box.appendChild(check("국민연금 수령", sp.np.enabled !== false, (v) => { sp.np.enabled = v; done(); }));
    const g2 = mk("div", "ph-row");
    g2.appendChild(num("개시 나이(배우자 나이)", sp.np.startAge, 60, 70, 1, (v) => { sp.np.startAge = Math.round(v); done(); }));
    g2.appendChild(num("월 수령액(백만원)", sp.np.monthlyAmountAtStart, 0, 20, 0.1, (v) => { sp.np.monthlyAmountAtStart = v; done(); }));
    g2.appendChild(num("과세 비중(%)", sp.np.taxableRatio, 0, 100, 5, (v) => { sp.np.taxableRatio = v; done(); }));
    box.appendChild(g2);
    box.appendChild(check("물가에 연동", sp.np.linkToInflation !== false, (v) => { sp.np.linkToInflation = v; done(); }));

    box.appendChild(mk("div", "ph-title", "배우자 근로소득"));
    box.appendChild(check("배우자 근로 소득 있음", sp.work.enabled, (v) => { sp.work.enabled = v; renderSpousePanel(); done(); }));
    if (sp.work.enabled) {
      const g3 = mk("div", "ph-row");
      g3.appendChild(num("시작 나이(배우자 나이)", sp.work.startAge, 20, 90, 1, (v) => { sp.work.startAge = Math.round(v); done(); }));
      g3.appendChild(num("기간(년)", sp.work.workYears, 1, 40, 1, (v) => { sp.work.workYears = Math.round(v); done(); }));
      g3.appendChild(num("세전 월급(백만원)", sp.work.monthlyGrossSalary, 0, 30, 0.1, (v) => { sp.work.monthlyGrossSalary = v; done(); }));
      box.appendChild(g3);
    }
    const age = Number(currentState.meta.currentAge) + Number(sp.ageDiff);
    box.appendChild(mk("div", "hint", `현재 배우자 나이 ${age}세 가정. 배우자 소득의 세금은 배우자 본인 기준(연금소득공제·기본공제 150만원)으로 따로 계산하고, 배우자가 직장에 다니면 4대보험이 반영됩니다. 본인이 피부양자가 되려면 소득 연 2,000만원 이하·재산 과세표준 5.4억원 이하여야 하며 친족 요건은 확인하지 않습니다.`));
  }

  function renderEventsPanel() {
    const box = document.getElementById("eventsContainer");
    if (!box) return;
    if (!Array.isArray(currentState.events)) currentState.events = [];
    const evs = currentState.events;
    box.innerHTML = "";
    const done = () => { recalculateAndRender(); scheduleAutoSave(); };

    const addRow = document.createElement("div");
    addRow.className = "ev-add";
    const sel = document.createElement("select");
    sel.className = "select-input";
    sel.setAttribute("aria-label", "생애 이벤트 추가");
    sel.innerHTML = `<option value="">＋ 예시에서 추가…</option>` + EVENT_PRESETS.map((p, i) => `<option value="${i}">${p.kind === "in" ? "▲" : "▼"} ${p.label}</option>`).join("") + `<option value="custom">직접 입력(빈 항목)</option>`;
    sel.addEventListener("change", () => {
      if (sel.value === "") return;
      const p = sel.value === "custom" ? { label: "새 이벤트", kind: "out", amount: 10, age: Math.max(currentState.meta.currentAge + 1, 60) } : EVENT_PRESETS[Number(sel.value)];
      evs.push({ label: p.label, kind: p.kind, amount: p.amount, age: p.age, ...(p.years > 1 ? { years: p.years } : {}), ...(p.fixed ? { fixed: true } : {}), ...(p.growth ? { growth: p.growth } : {}) });
      renderEventsPanel();
      done();
    });
    addRow.appendChild(sel);
    box.appendChild(addRow);

    // 의료·돌봄 비용 추가: 실손·간병보험료(해마다 인상) + 장기요양·돌봄 본인부담(기간 한정)을 반복 이벤트로 넣어 줌
    {
      const det = document.createElement("details");
      det.className = "ev-loan";
      det.innerHTML = `<summary>🩺 의료·돌봄 비용 계산해서 추가</summary>
        <div class="ev-grid">
          <label>실손·간병보험료(만원/월)<input type="number" class="num-input mc-prem" min="0" step="1" value="15" /></label>
          <label>가입 시작 나이<input type="number" class="num-input mc-from" min="20" max="100" step="1" value="${Math.max(currentState.meta.currentAge, 55)}" /></label>
          <label>연 인상률(%)<input type="number" class="num-input mc-g" min="0" max="15" step="0.5" value="5" /></label>
          <label>유지 기간(년)<input type="number" class="num-input mc-y" min="1" max="50" step="1" value="30" /></label>
          <label>돌봄 본인부담(만원/월)<input type="number" class="num-input mc-care" min="0" step="10" value="150" /></label>
          <label>돌봄 시작 나이<input type="number" class="num-input mc-cfrom" min="60" max="100" step="1" value="82" /></label>
          <label>돌봄 기간(년)<input type="number" class="num-input mc-cy" min="1" max="30" step="1" value="5" /></label>
        </div>
        <div class="hint mc-out" aria-live="polite"></div>
        <button type="button" class="btn mc-add">보험료·돌봄비를 지출 이벤트로 추가</button>`;
      const q = (c) => det.querySelector(c), v = (c) => Number(q(c).value) || 0;
      const calc = () => {
        const prem = v(".mc-prem") * 12 / 100, from = Math.round(v(".mc-from")), g = v(".mc-g"), y = Math.max(1, Math.round(v(".mc-y")));
        const care = v(".mc-care") * 12 / 100, cfrom = Math.round(v(".mc-cfrom")), cy = Math.max(1, Math.round(v(".mc-cy")));
        let premTotal = 0;
        for (let i = 0; i < y; i++) premTotal += prem * Math.pow(1 + g / 100, i);
        return { prem, from, g, y, care, cfrom, cy, premTotal, careTotal: care * cy };
      };
      const show = () => {
        const c = calc();
        q(".mc-out").textContent = `보험료 연 ${(c.prem * 100).toFixed(0)}만원에서 시작해 ${c.y}년간 약 ${(c.premTotal).toFixed(1)}백만원(물가 반영 전, 인상률 ${c.g}%), 돌봄비 ${c.cy}년간 약 ${c.careTotal.toFixed(1)}백만원(현재가치). 합계 약 ${(c.premTotal + c.careTotal).toFixed(1)}백만원. 금액은 예시이며 실제 보험료·장기요양 본인부담(급여·비급여·간병인 비용)을 확인해 넣으세요.`;
      };
      det.querySelectorAll("input").forEach((el) => el.addEventListener("input", show));
      q(".mc-add").addEventListener("click", () => {
        const c = calc();
        if (c.prem > 0) evs.push({ label: "실손·간병보험료", kind: "out", amount: Math.round(c.prem * 100) / 100, age: c.from, years: c.y, ...(c.g ? { growth: c.g } : {}) });
        if (c.care > 0) evs.push({ label: "장기요양·돌봄 본인부담", kind: "out", amount: Math.round(c.care * 100) / 100, age: c.cfrom, years: c.cy });
        renderEventsPanel();
        done();
      });
      show();
      box.appendChild(det);
    }

    // 대출 상환 계산기: 잔액·금리·남은 기간 → 연 상환액을 구해 반복 지출 이벤트로 추가
    if (window.SimulatorDebt) {
      const det = document.createElement("details");
      det.className = "ev-loan";
      det.innerHTML = `<summary>🏦 대출 상환 계산해서 추가</summary>
        <div class="ev-grid">
          <label>대출 잔액(백만원)<input type="number" class="num-input lo-bal" min="0" step="10" value="150" /></label>
          <label>연 금리(%)<input type="number" class="num-input lo-rate" min="0" max="30" step="0.1" value="4.5" /></label>
          <label>남은 기간(년)<input type="number" class="num-input lo-years" min="1" max="40" step="1" value="10" /></label>
          <label>상환 방식<select class="select-input lo-method"><option value="annuity">원리금균등</option><option value="principal">원금균등(첫해 기준)</option></select></label>
        </div>
        <div class="hint lo-out" aria-live="polite"></div>
        <button type="button" class="btn lo-add">이 대출을 지출 이벤트로 추가</button>`;
      const g = (c) => det.querySelector(c);
      const calc = () => window.SimulatorDebt.loanPlan({ balance: g(".lo-bal").value, ratePct: g(".lo-rate").value, years: g(".lo-years").value, method: g(".lo-method").value });
      const show = () => {
        const r = calc();
        g(".lo-out").textContent = `첫해 연 상환액 약 ${r.yearlyFirst.toFixed(1)}백만원(월 약 ${(r.monthlyFirst * 100).toFixed(0)}만원), 총 이자 약 ${r.totalInterest.toFixed(1)}백만원. 이벤트는 매년 같은 금액(원리금균등 기준)으로 들어가며 물가 연동은 하지 않습니다. 변동금리·중도상환은 반영하지 않습니다.`;
      };
      det.querySelectorAll("input,select").forEach((el) => el.addEventListener("input", show));
      g(".lo-add").addEventListener("click", () => {
        const r = calc();
        if (!(r.balance > 0)) return;
        evs.push({ label: "대출 원리금 상환", kind: "out", amount: Math.round(r.yearlyFirst * 10) / 10, age: Math.max(currentState.meta.currentAge, 20), years: r.years, fixed: true });
        renderEventsPanel();
        done();
      });
      show();
      box.appendChild(det);
    }

    if (!evs.length) {
      const empty = document.createElement("div");
      empty.className = "hint";
      empty.style.margin = "6px 0 2px";
      empty.textContent = "특정 나이에 한 번 나가거나 들어오는 돈(자녀 결혼, 수리비, 일시금, 상속 등)을 추가하면 자산 그래프에 표시되고 자금이 모자라면 경고합니다.";
      box.appendChild(empty);
      return;
    }

    const sorted = evs.map((e, i) => ({ e, i })).sort((x, y) => (Number(x.e.age) || 0) - (Number(y.e.age) || 0));
    for (const { e, i } of sorted) {
      const row = document.createElement("div");
      row.className = "ev-row";
      row.innerHTML = `
        <input type="text" class="input-text ev-label" value="${esc(e.label || "")}" aria-label="이벤트 이름" />
        <div class="ev-grid">
          <label>나이<input type="number" class="num-input ev-age" min="${currentState.meta.currentAge}" max="${currentState.meta.endAge}" step="1" value="${Number(e.age) || 60}" /></label>
          <label>금액(백만원)<input type="number" class="num-input ev-amt" min="0" step="1" value="${Number(e.amount) || 0}" /></label>
          <label>기간(년)<input type="number" class="num-input ev-years" min="1" max="60" step="1" value="${Math.max(1, Math.round(Number(e.years) || 1))}" /></label>
          <label>구분<select class="select-input ev-kind"><option value="out"${e.kind !== "in" ? " selected" : ""}>지출 ▼</option><option value="in"${e.kind === "in" ? " selected" : ""}>수입 ▲</option></select></label>
          <button type="button" class="btn btn-danger ev-del" title="삭제" aria-label="이벤트 삭제">✕</button>
        </div>
        <label class="ev-fixed"><input type="checkbox" class="ev-fix"${e.fixed ? " checked" : ""} /> 물가 연동 안 함(명목 금액 고정, 대출 원리금 등)</label>
        <label class="ev-fixed">연 추가 인상(%) <input type="number" class="num-input ev-growth" min="-20" max="30" step="0.5" value="${Number(e.growth) || 0}" style="width:70px" /> <span class="hint">기간이 2년 이상일 때(보험료 인상 등)</span></label>
        <div class="range-msg ev-msg" hidden></div>`;
      const msg = row.querySelector(".ev-msg");
      const check = () => {
        const age = Number(e.age), m = currentState.meta;
        let t = "";
        if (!(age >= m.currentAge && age <= m.endAge)) t = `⚠️ ${m.currentAge}~${m.endAge}세 범위 밖이라 계산에 반영되지 않습니다.`;
        else if (Number(e.amount) >= 1000) t = "⚠️ 금액이 10억원 이상입니다. 단위(백만원)를 확인하세요.";
        msg.hidden = !t; msg.textContent = t;
      };
      row.querySelector(".ev-label").addEventListener("input", (ev) => { e.label = ev.target.value; done(); });
      row.querySelector(".ev-age").addEventListener("input", (ev) => { e.age = Number(ev.target.value); check(); done(); });
      row.querySelector(".ev-amt").addEventListener("input", (ev) => { e.amount = Number(ev.target.value); check(); done(); });
      row.querySelector(".ev-kind").addEventListener("change", (ev) => { e.kind = ev.target.value; done(); });
      row.querySelector(".ev-years").addEventListener("input", (ev) => { const v = Math.max(1, Math.min(60, Math.round(Number(ev.target.value)) || 1)); if (v > 1) e.years = v; else delete e.years; done(); });
      row.querySelector(".ev-growth").addEventListener("input", (ev) => { const g = Number(ev.target.value); if (Number.isFinite(g) && g !== 0) e.growth = Math.max(-20, Math.min(30, g)); else delete e.growth; done(); });
      row.querySelector(".ev-fix").addEventListener("change", (ev) => { if (ev.target.checked) e.fixed = true; else delete e.fixed; done(); });
      row.querySelector(".ev-del").addEventListener("click", () => { evs.splice(i, 1); renderEventsPanel(); done(); });
      check();
      box.appendChild(row);
    }
    const note = document.createElement("div");
    note.className = "hint";
    note.style.marginTop = "6px";
    note.textContent = "금액은 현재가치(물가만큼 증액, '물가 연동 안 함'을 켜면 명목 고정)이며 연초에 반영됩니다. 기간이 2년 이상이면 시작 나이부터 매년 반복됩니다. 지출은 일반 투자 → ISA → 연금저축 → IRP → DC 순으로 인출하고(연금계좌는 55세 이후), 세금은 반영하지 않습니다.";
    box.appendChild(note);
  }

  // ---- 위험 신호 및 가정 흔들어 보기 (analysis.js) ----
  function esc(t) {
    return String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function renderWarnings(sim) {
    const box = document.getElementById("warningsBox");
    if (!box || !window.SimulatorAnalysis) return;
    const A = window.SimulatorAnalysis;
    let thresholds = [];
    try { thresholds = A.analyzeThresholds(window.SimulatorEngine, currentState).map((w) => ({ level: w.level, text: "세금 기준선: " + w.text })); } catch (_) {}
    const items = A.analyzeInputs(currentState).map((w) => ({ level: w.level, text: "입력 점검: " + w.text }))
      .concat(A.analyzeWarnings(sim, currentState), thresholds);
    if (!items.length) {
      box.innerHTML = '<div class="wn wn-ok">✅ 소득 공백·자산 소진·목표 미달 등 주요 위험 신호가 발견되지 않았습니다.</div>';
      return;
    }
    // 한 줄 요약(분류 + 첫 문장)만 보여 주고, 나머지 설명은 눌러서 펼칩니다.
    const icon = { danger: "🚨", warn: "⚠️", info: "ℹ️" };
    const order = { danger: 0, warn: 1, info: 2 };
    items.sort((a, b) => (order[a.level] ?? 3) - (order[b.level] ?? 3));
    const split = (t) => {
      const m = /^([^:：]{1,12})[:：]\s*(.*)$/.exec(t);
      const tag = m ? m[1] : "", body = m ? m[2] : t;
      const cut = body.search(/\.\s/); // 첫 문장 끝(소수점 1.5 같은 경우는 뒤에 공백이 없어 제외)
      return cut > 0 ? { tag, head: body.slice(0, cut + 1), rest: body.slice(cut + 2) } : { tag, head: body, rest: "" };
    };
    const cnt = (lv) => items.filter((w) => w.level === lv).length;
    const sum = [["danger", "위험"], ["warn", "주의"], ["info", "참고"]].filter(([lv]) => cnt(lv)).map(([lv, nm]) => `${icon[lv]} ${nm} ${cnt(lv)}`).join(" · ");
    box.innerHTML = `<div class="wn-summary">점검 결과 ${items.length}건 <span>${sum}</span><small>항목을 누르면 자세한 설명이 나옵니다</small></div>` +
      items.map((w) => {
        const x = split(w.text);
        const tag = x.tag ? `<span class="wn-tag">${esc(x.tag)}</span>` : "";
        return x.rest
          ? `<details class="wn wn-${w.level}"><summary>${icon[w.level] || ""} ${tag}${esc(x.head)}</summary><p>${esc(x.rest)}</p></details>`
          : `<div class="wn wn-${w.level}">${icon[w.level] || ""} ${tag}${esc(x.head)}</div>`;
      }).join("");
  }

  // 왼쪽 입력 패널 접기/펼치기: 제목을 누르면 접힙니다. 선택은 이 브라우저에 기억합니다.
  function setupCollapsiblePanels() {
    const KEY = "pension_panels_collapsed_v1";
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { saved = {}; }
    const defaults = {
      "scenario-panel": true,
      "target-panel": !(currentState.target && currentState.target.enabled),
      "events-panel": !(Array.isArray(currentState.events) && currentState.events.length),
      "settings-panel": false,
    };
    Object.keys(defaults).forEach((id) => {
      const panel = document.getElementById(id);
      const head = panel && panel.querySelector(".panel-box-header");
      if (!head || head.dataset.collapsible) return;
      head.dataset.collapsible = "1";
      head.setAttribute("role", "button");
      head.tabIndex = 0;
      const chev = document.createElement("span");
      chev.className = "panel-chev";
      chev.setAttribute("aria-hidden", "true");
      chev.textContent = "▾";
      head.appendChild(chev);
      const apply = (c) => { panel.classList.toggle("collapsed", c); head.setAttribute("aria-expanded", String(!c)); };
      apply(id in saved ? !!saved[id] : defaults[id]);
      const toggle = (e) => {
        if (e.target.closest("button, input, select, a, label")) return; // 제목 안의 버튼은 그대로 동작
        const c = !panel.classList.contains("collapsed");
        apply(c); saved[id] = c;
        try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (_) {}
      };
      head.addEventListener("click", toggle);
      head.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(e); } });
    });
    // 주소의 #패널id(예: 매뉴얼 링크 simulation.html#target-panel)로 오면 그 패널을 펼칩니다.
    const openFromHash = () => {
      const t = document.getElementById(location.hash.slice(1));
      if (t && t.classList.contains("collapsed")) { t.classList.remove("collapsed"); const h = t.querySelector(".panel-box-header"); if (h) h.setAttribute("aria-expanded", "true"); }
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
  }

  let stressTimer = null;
  function scheduleStress() {
    const det = document.getElementById("stressPanel");
    if (!det || !det.open || !window.SimulatorAnalysis) return;
    clearTimeout(stressTimer);
    stressTimer = setTimeout(renderStress, 450);
  }

  function renderStress() {
    const A = window.SimulatorAnalysis;
    const E = window.SimulatorEngine;
    const out = document.getElementById("stressBody");
    if (!out) return;
    const fmt = (v) => v.toFixed(2);
    const sgn = (v, d = 2) => (v >= 0 ? "+" : "") + v.toFixed(d);
    const cls = (v) => (Math.abs(v) < 0.005 ? "" : v > 0 ? "pos" : "neg");
    const st = A.runStress(E, currentState);
    const sens = A.runSensitivity(E, currentState);
    const dep = (a) => (a ? `${a}세 소진` : "유지");
    out.innerHTML = `
      <h3>① 낙관 · 기준 · 비관 (현재가치 기준)</h3>
      <div class="table-wrapper"><table class="sim-table"><thead><tr>
        <th>시나리오</th><th>가정</th><th>월평균 실수령</th><th>75세 월 실수령</th><th>종료 금융자산</th><th>종료 순자산</th><th>자산 소진</th></tr></thead><tbody>
        ${st.map((r) => `<tr><td><strong>${r.label}</strong></td><td style="text-align:left">${r.note}</td>
          <td>${fmt(r.avgNet)}</td><td>${fmt(r.age75Net)}</td><td>${r.finalFinancial.toFixed(0)}</td><td>${r.finalNetWorth.toFixed(0)}</td>
          <td>${dep(r.depletionAge)}</td></tr>`).join("")}
      </tbody></table></div>
      <h3>② 한 가지씩 바꿨을 때 (기준 대비 변화)</h3>
      <div class="table-wrapper"><table class="sim-table"><thead><tr>
        <th>변경</th><th>월평균 실수령 변화</th><th>종료 순자산 변화</th><th>자산 소진</th></tr></thead><tbody>
        ${sens.rows.map((r) => `<tr><td style="text-align:left">${r.label}</td>
          <td class="${cls(r.avgNetDelta)}">${sgn(r.avgNetDelta)}</td><td class="${cls(r.finalNetWorthDelta)}">${sgn(r.finalNetWorthDelta, 0)}</td>
          <td>${dep(r.depletionAge)}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="hint">단위: 백만원(현재가치). 수익률은 계좌형 연금·주식의 자본수익률을 함께 이동합니다. 값이 클수록 그 가정이 결과를 크게 좌우합니다.</p>`;
  }

  // ---- 인쇄용 리포트 ----
  function renderPrintSummary() {
    const box = document.getElementById("printSummary");
    if (!box) return;
    const m = currentState.meta, tx = currentState.taxConfig;
    const modeTxt = m.valueMode === "real" ? "현재가치(물가할인)" : "명목가치";
    const rateTxt = tx.rateYear === "custom" ? "직접 입력/저장 당시 값" : `${tx.rateYear}년 기준`;
    const rows = [...document.querySelectorAll("#assetCardsContainer .asset-card")].map((c) => {
      const t = c.querySelector(".asset-title-wrap span:last-child");
      const b = c.querySelector(".asset-summary-badge");
      const off = c.classList.contains("disabled-asset");
      return `<tr><td>${esc(t ? t.textContent : "")}</td><td>${off ? "제외" : esc(b ? b.textContent : "")}</td></tr>`;
    }).join("");
    const t = currentState.target;
    box.innerHTML = `
      <h1>노후 현금흐름(CIF) 시뮬레이션 리포트</h1>
      <p class="ps-meta">${esc(m.title || "")} · 작성일 ${new Date().toLocaleDateString("ko-KR")} · 금액 단위 백만원</p>
      <table class="ps-table"><tbody>
        <tr><th>계산 기간</th><td>${m.currentAge}세 ~ ${m.endAge}세</td><th>물가상승률</th><td>${m.inflationRate}%</td></tr>
        <tr><th>값 기준</th><td>${modeTxt}</td><th>보험료율 기준</th><td>${rateTxt} (건보 ${tx.nhisRate}%, 장기요양 ${tx.ltciRateOfNhis}%, 점수당 ${tx.nhisPointValue}원)</td></tr>
        <tr><th>목표 생활비</th><td>${t.enabled ? `월 ${t.netMonthly}백만원 (${t.measure === "net" ? "세후" : "세전"}, ${t.basis === "real" ? "현재가치" : "명목"}, ${t.startAge}세부터)` : "미설정"}</td><th>사적연금 과세</th><td>${esc(tx.privatePensionOver15MMode)}</td></tr>
      </tbody></table>
      ${(currentState.events || []).length ? `<h3>생애 이벤트</h3><table class="ps-table"><tbody>${[...currentState.events].sort((x, y) => x.age - y.age).map((e) => `<tr><td>${esc(e.age)}세</td><td>${esc(e.label || "")}</td><td>${e.kind === "in" ? "수입 +" : "지출 -"}${esc(e.amount)}백만원${Number(e.years) > 1 ? ` × ${esc(e.years)}년` : ""}${Number(e.growth) ? ` (연 ${esc(e.growth)}% 인상)` : ""}${e.fixed ? "(명목 고정)" : "(현재가치)"}</td></tr>`).join("")}</tbody></table>` : ""}
      <h3>자산별 입력 요약</h3>
      <table class="ps-table"><tbody>${rows}</tbody></table>`;
  }

  function printReport() {
    renderPrintSummary();
    const sp = document.getElementById("stressPanel");
    if (sp && !sp.open) { sp.open = true; renderStress(); }
    setTimeout(() => window.print(), 50);
  }

  // ---- 인출 방식 비교 ----
  let strategyTimer = null;
  function scheduleStrategies() {
    const det = document.getElementById("strategyPanel");
    if (!det || !det.open || !window.SimulatorAnalysis) return;
    clearTimeout(strategyTimer);
    strategyTimer = setTimeout(renderStrategies, 500);
  }

  function renderStrategies() {
    const out = document.getElementById("strategyBody");
    if (!out) return;
    const res = window.SimulatorAnalysis.runWithdrawalStrategies(window.SimulatorEngine, currentState);
    if (!res.applicable) {
      out.innerHTML = currentState.target.enabled
        ? '<p class="hint">목표 생활비 자동조절이 켜져 있으면 인출 방식이 자동으로 정해지므로 비교하지 않습니다. 자동조절을 끄면 비교할 수 있습니다.</p>'
        : '<p class="hint">비교할 계좌(퇴직연금 DC·IRP·연금저축, 평가액 > 0)가 없습니다.</p>';
      return;
    }
    const cols = [
      ["월평균 실수령", "avgNet", 1, 2], ["75세 월 실수령", "age75Net", 1, 2], ["85세 월 실수령", "age85Net", 1, 2],
      ["평균 세금·보험료", "avgCost", -1, 2], ["종료 금융자산", "finalFinancial", 1, 0], ["소득 공백(년)", "gapYears", -1, 0],
    ];
    const best = {};
    cols.forEach(([, k, dir]) => {
      const vals = res.rows.map((r) => r[k]);
      best[k] = dir > 0 ? Math.max(...vals) : Math.min(...vals);
    });
    const names = { dcPension: "퇴직연금 DC", irp: "IRP", pensionSavings: "연금저축" };
    out.innerHTML = `
      <p class="hint">대상: ${res.accounts.map((k) => names[k]).join(" · ")} (현재가치 기준, 백만원). 초록색이 가장 유리한 값입니다.</p>
      <div class="table-wrapper"><table class="sim-table"><thead><tr><th>방식</th><th>설명</th>
        ${cols.map((c) => `<th>${c[0]}</th>`).join("")}<th>자산 소진</th></tr></thead><tbody>
        ${res.rows.map((r) => `<tr><td><strong>${r.label}</strong></td><td style="text-align:left">${r.note}</td>
          ${cols.map(([, k, , d]) => {
            const same = res.rows.every((x) => Math.abs(x[k] - r[k]) < 1e-9);
            return `<td class="${!same && Math.abs(r[k] - best[k]) < 1e-9 ? "pos" : ""}">${r[k].toFixed(d)}</td>`;
          }).join("")}
          <td>${r.depletionAge ? r.depletionAge + "세 소진" : "유지"}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="hint">수령 기간·월 인출액·인출 비율은 각 계좌에 입력한 값을 그대로 씁니다. 방식마다 값이 달라지면 결과가 달라지므로 우열은 입력값에 따라 바뀔 수 있습니다.</p>`;
  }

  // ---- 국민연금 손익분기 ----
  function fmtAgeYM(age) {
    if (age === null || age === undefined) return "기간 내 없음";
    let y = Math.floor(age + 1e-9), mo = Math.round((age - y) * 12);
    if (mo >= 12) { y += 1; mo = 0; }
    return mo ? `${y}세 ${mo}개월` : `${y}세`;
  }

  function npLineSvg(res, key, endAge) {
    const W = 600, H = 280, L = 52, R = 12, T = 12, B = 28;
    const show = [res.options[0].startAge, res.ref, 70].filter((v, i, arr) => arr.indexOf(v) === i && res.lines[key][v]);
    const color = { [show[0]]: "#f59e0b", [res.ref]: "#38bdf8", 70: "#10b981" };
    let xmin = Infinity, xmax = -Infinity, ymax = 0;
    show.forEach((a) => res.lines[key][a].forEach((p) => { xmin = Math.min(xmin, p.age); xmax = Math.max(xmax, p.age); ymax = Math.max(ymax, p.v); }));
    ymax *= 1.06;
    const X = (v) => L + ((v - xmin) / (xmax - xmin || 1)) * (W - L - R);
    const Y = (v) => T + (1 - v / ymax) * (H - T - B);
    let g = "";
    for (let i = 0; i <= 4; i++) {
      const v = (ymax / 4) * i;
      g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--border-color)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" style="fill:var(--text-muted)">${v.toFixed(0)}</text>`;
    }
    for (let ag = Math.ceil(xmin / 5) * 5; ag <= xmax; ag += 5) g += `<text x="${X(ag)}" y="${H - 8}" text-anchor="middle" font-size="11" style="fill:var(--text-muted)">${ag}세</text>`;
    if (res.userEndAge >= xmin && res.userEndAge <= xmax) {
      g += `<line x1="${X(res.userEndAge)}" x2="${X(res.userEndAge)}" y1="${T}" y2="${H - B}" stroke-dasharray="5 4" style="stroke:var(--accent-yellow)"/><text x="${X(res.userEndAge) - 4}" y="${T + 10}" text-anchor="end" font-size="11" style="fill:var(--accent-yellow)">종료 나이 ${res.userEndAge}세</text>`;
    }
    show.forEach((a) => {
      g += `<polyline fill="none" stroke="${color[a]}" stroke-width="2.4" points="${res.lines[key][a].map((p) => `${X(p.age).toFixed(1)},${Y(p.v).toFixed(1)}`).join(" ")}"/>`;
    });
    // 손익분기 점
    res.options.filter((o) => show.includes(o.startAge) && !o.isRef).forEach((o) => {
      const be = key === "gross" ? o.breakEvenGross : o.breakEvenNet;
      if (be === null) return;
      const pts = res.lines[key][res.ref];
      const near = pts.reduce((best, p) => (Math.abs(p.age - be) < Math.abs(best.age - be) ? p : best), pts[0]);
      g += `<circle cx="${X(be)}" cy="${Y(near.v)}" r="5" style="fill:var(--bg-panel)" stroke="${color[o.startAge]}" stroke-width="2"/>`;
    });
    const legend = show.map((a) => `<span><i style="background:${color[a]}"></i>${a}세 개시${a === res.ref ? " (기준)" : a < res.ref ? " (조기)" : " (연기)"}</span>`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="국민연금 누적 수령액">${g}</svg><div class="cmp-legend">${legend}<span>○ 손익분기</span></div>`;
  }

  function renderNpPanel() {
    const out = document.getElementById("npBody");
    if (!out || !window.SimulatorAnalysis) return;
    const res = window.SimulatorAnalysis.npBreakeven(window.SimulatorEngine, currentState);
    if (!res.ok) { out.innerHTML = `<p class="hint">${esc(res.reason)}</p>`; return; }
    const key = document.getElementById("npBasis").value === "net" ? "net" : "gross";
    const cum = key === "net" ? "cumNet" : "cumGross";
    const be = key === "net" ? "breakEvenNet" : "breakEvenGross";
    const ref = res.options.find((o) => o.isRef);
    const early = res.options[0];
    const late = res.options[res.options.length - 1];
    const sentences = [];
    if (early.startAge < res.ref) sentences.push(`${early.startAge}세 조기수령은 ${res.ref}세 기준수령보다 ${fmtAgeYM(early[be])}까지 누적 수령액이 앞서고, 그 뒤로는 기준수령이 따라잡습니다(월 수령액 ${Math.round((early.factor - 1) * 100)}%).`);
    if (late.startAge > res.ref) sentences.push(`${late.startAge}세 연기수령은 ${res.ref}세 기준수령보다 ${fmtAgeYM(late[be])} 이후부터 누적 수령액이 앞섭니다(월 수령액 +${Math.round((late.factor - 1) * 100)}%).`);
    const endKey = res.userEndAge >= 90 ? 90 : 85;
    const ranked = [early, ref, late].filter((o, i, arr) => arr.indexOf(o) === i).sort((x, y) => y[cum][endKey] - x[cum][endKey]);
    sentences.push(`${endKey}세까지 누적 수령액은 ${ranked.map((o) => `${o.startAge}세 개시 ${fmtKoreanMoneyHint(o[cum][endKey])}`).join(" > ")} 순입니다.`);
    out.innerHTML = `
      <p class="np-sum">${sentences.map(esc).join("<br/>")}</p>
      <div class="np-chart">${npLineSvg(res, key, res.userEndAge)}</div>
      <div class="table-wrapper"><table class="sim-table"><thead><tr>
        <th>개시 나이</th><th>월 수령액</th><th>기준 대비</th><th>80세 누적</th><th>85세 누적</th><th>90세 누적</th><th>${res.ref}세 기준과 손익분기</th></tr></thead><tbody>
        ${res.options.map((o) => `<tr${o.isRef ? ' class="np-ref"' : ""}><td><strong>${o.startAge}세</strong>${o.startAge < res.ref ? " 조기" : o.startAge > res.ref ? " 연기" : " 기준"}</td>
          <td>${o.monthly.toFixed(2)}</td><td>${o.factor === null ? "-" : (o.factor >= 1 ? "+" : "") + Math.round((o.factor - 1) * 100) + "%"}</td>
          <td>${o[cum][80].toFixed(0)}</td><td>${o[cum][85].toFixed(0)}</td><td>${o[cum][90].toFixed(0)}</td>
          <td>${o.isRef ? "-" : fmtAgeYM(o[be])}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="hint">단위: 백만원, 현재가치(물가 환산) 기준. 국민연금만 있는 상태로 계산하며, 세후는 국민연금 소득세와 건강보험료를 뺀 값입니다. 손익분기는 월 단위로 계산해 ±1개월 오차가 있고, 투자수익이나 할인(시간가치)은 반영하지 않았습니다. 연기수령은 연기한 기간의 생활비를 다른 소득으로 마련할 수 있어야 의미가 있습니다.</p>`;
  }

  function scheduleNp() {
    const det = document.getElementById("npPanel");
    if (!det || !det.open) return;
    clearTimeout(scheduleNp.t);
    scheduleNp.t = setTimeout(renderNpPanel, 500);
  }

  // ---- ISA 만기 자금 활용 비교 ----
  let isaTimer = null;
  function scheduleIsaCompare() {
    const det = document.getElementById("isaPanel");
    if (!det || !det.open || !window.SimulatorAnalysis) return;
    clearTimeout(isaTimer);
    isaTimer = setTimeout(renderIsaCompare, 500);
  }

  function renderIsaCompare() {
    const out = document.getElementById("isaBody");
    if (!out) return;
    const res = window.SimulatorAnalysis.runIsaStrategies(window.SimulatorEngine, currentState);
    if (!res.applicable) {
      out.innerHTML = '<p class="hint">자산 카드 "6-1. ISA"를 켜고 현재 평가액 또는 월 납입액을 입력하면 만기 자금 활용 방식을 비교할 수 있습니다.</p>';
      return;
    }
    const cols = [
      ["월평균 실수령", "avgNet", 1, 2], ["총 세금 합계", "totalTax", -1, 2], ["ISA 추가 세액공제", "isaCreditTotal", 1, 2],
      ["ISA 만기 이익 과세", "isaTaxTotal", -1, 2], ["종료 금융자산", "finalFinancial", 1, 0], ["종료 순자산", "finalNetWorth", 1, 0],
    ];
    const best = {};
    cols.forEach(([, k, dir]) => { const v = res.rows.map((r) => r[k]); best[k] = dir > 0 ? Math.max(...v) : Math.min(...v); });
    out.innerHTML = `
      ${res.pensionSavingsOn ? "" : '<p class="hint neg">⚠️ 연금저축 자산이 꺼져 있어 "이전" 방식은 이전되지 않고 인출·재가입으로 처리됩니다. 연금저축을 켜세요.</p>'}
      <p class="hint">현재가치 기준, 백만원. 초록색이 가장 유리한 값입니다. 인출 방식·수익률 등 다른 입력은 그대로 두고 만기 자금의 사용 방식만 바꿉니다.</p>
      <div class="table-wrapper"><table class="sim-table"><thead><tr><th>방식</th><th>설명</th>${cols.map((c) => `<th>${c[0]}</th>`).join("")}</tr></thead><tbody>
        ${res.rows.map((r) => `<tr><td><strong>${r.label}</strong></td><td style="text-align:left">${r.note}</td>
          ${cols.map(([, k, , d]) => {
            const same = res.rows.every((x) => Math.abs(x[k] - r[k]) < 1e-9);
            return `<td class="${!same && Math.abs(r[k] - best[k]) < 1e-9 ? "pos" : ""}">${r[k].toFixed(d)}</td>`;
          }).join("")}</tr>`).join("")}
      </tbody></table></div>`;
  }

  // ---- 목표 역산 ----
  let reverseRunning = false;
  async function runReverseUi() {
    if (reverseRunning) return;
    const out = document.getElementById("reverseBody");
    const btn = document.getElementById("reverseRun");
    const inp = document.getElementById("reverseTarget");
    const tgt = Math.max(0, Number(inp.value) || 0);
    reverseRunning = true;
    btn.disabled = true;
    try {
      const r = await window.SimulatorAnalysis.solveReverse(window.SimulatorEngine, currentState, tgt, (p) => {
        btn.textContent = `계산 중… ${Math.round(p * 100)}%`;
      });
      if (!r.ok) { out.innerHTML = `<p class="hint">${esc(r.reason)}</p>`; return; }
      const basisTxt = `${r.measure === "net" ? "세후 실수령" : "세전 총액"} · ${r.basis === "real" ? "현재가치(매년 물가만큼 증액)" : "명목 고정액"}`;
      const m = r.maxSustainable;
      const diff = m - r.target;
      const reqTxt = r.requiredScale === null
        ? `<div class="rv-sub neg">${esc(r.note)}</div>`
        : r.requiredScale === 0
          ? `<div class="rv-big pos">추가 자산 불필요</div><div class="rv-sub">${esc(r.note)}</div>`
          : `<div class="rv-big ${r.gap > 0 ? "neg" : "pos"}">${r.requiredFinancial.toFixed(0)}<span> 백만원</span></div>
             <div class="rv-sub">현재 금융자산 ${r.currentFinancial.toFixed(0)}백만원의 <strong>${r.requiredScale.toFixed(2)}배</strong> ·
             ${r.gap > 0 ? `<strong class="neg">${r.gap.toFixed(0)}백만원 부족</strong>` : `<strong class="pos">${(-r.gap).toFixed(0)}백만원 여유</strong>`}</div>`;
      out.innerHTML = `
        <div class="rv-grid">
          <div class="rv-card">
            <div class="rv-label">① 지금 자산으로 지속 가능한 최대 월 현금흐름</div>
            <div class="rv-big ${diff >= 0 ? "pos" : "neg"}">${m >= 400 ? "400+" : m.toFixed(2)}<span> 백만원/월</span></div>
            <div class="rv-sub">목표 ${r.target}백만원 대비 <strong class="${diff >= 0 ? "pos" : "neg"}">${diff >= 0 ? "+" : ""}${diff.toFixed(2)}</strong> (약 ${Math.round(m * 100)}만원)</div>
          </div>
          <div class="rv-card">
            <div class="rv-label">② 목표 ${r.target}백만원을 지키는 데 필요한 금융자산</div>
            ${reqTxt}
          </div>
        </div>
        <p class="hint">기준: ${basisTxt} · ${r.startAge}세부터 ${r.endAge}세까지 매년 목표를 채우는 조건(미달 연도 0). 부족분은 ${r.accounts.length}개 금융자산에서 우선순위대로 인출한다고 가정합니다.
          ②는 금융자산 평가액(퇴직연금 DC·IRP·연금저축·주식)을 같은 비율로 키우거나 줄여 찾은 값이며, 국민연금·주택연금·개인연금 월 수령액은 그대로입니다.</p>
        <button type="button" id="reverseApply" class="btn">이 목표를 '목표 생활비 자동조절'에 적용</button>`;
      document.getElementById("reverseApply").addEventListener("click", () => {
        currentState.target.netMonthly = r.target;
        currentState.target.enabled = true;
        rebuildAllControls();
        recalculateAndRender();
        scheduleAutoSave();
        setSaveStatus(`목표 생활비 ${r.target}백만원 적용됨`);
      });
    } catch (e) {
      out.innerHTML = '<p class="hint">계산 중 오류가 발생했습니다: ' + esc(e.message) + "</p>";
    } finally {
      reverseRunning = false;
      btn.disabled = false;
      btn.textContent = "▶ 계산";
    }
  }

  // ---- 몬테카를로 (수익률 변동 확률 분석) ----
  let mcKey = null;
  let mcRunning = false;

  function mcFanSvg(ages, band, color, unitLabel) {
    const W = 560, H = 260, L = 50, R = 10, T = 12, B = 26;
    const ymax = Math.max(1e-9, ...band.map((b) => b.p90)) * 1.08;
    const x0 = ages[0], x1 = ages[ages.length - 1];
    const X = (a) => L + ((a - x0) / (x1 - x0 || 1)) * (W - L - R);
    const Y = (v) => T + (1 - Math.max(0, v) / ymax) * (H - T - B);
    let g = "";
    for (let i = 0; i <= 4; i++) {
      const v = (ymax / 4) * i;
      g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--border-color)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" style="fill:var(--text-muted)">${v.toFixed(ymax > 50 ? 0 : 1)}</text>`;
    }
    for (let a = Math.ceil(x0 / 5) * 5; a <= x1; a += 5) {
      g += `<text x="${X(a)}" y="${H - 8}" text-anchor="middle" font-size="11" style="fill:var(--text-muted)">${a}세</text>`;
    }
    const up = ages.map((a, i) => `${X(a).toFixed(1)},${Y(band[i].p90).toFixed(1)}`);
    const lo = ages.map((a, i) => `${X(a).toFixed(1)},${Y(band[i].p10).toFixed(1)}`).reverse();
    g += `<polygon points="${up.concat(lo).join(" ")}" fill="${color}" fill-opacity="0.22"/>`;
    g += `<polyline fill="none" stroke="${color}" stroke-width="2.4" points="${ages.map((a, i) => `${X(a).toFixed(1)},${Y(band[i].p50).toFixed(1)}`).join(" ")}"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${unitLabel}">${g}</svg>`;
  }

  async function runMonteCarloUi() {
    if (mcRunning) return;
    const out = document.getElementById("mcBody");
    const btn = document.getElementById("mcRun");
    const n = Number(document.getElementById("mcN").value);
    const sigma = Number(document.getElementById("mcSigma").value) / 100;
    mcRunning = true;
    btn.disabled = true;
    const key = JSON.stringify(currentState);
    try {
      const r = await window.SimulatorAnalysis.runMonteCarlo(window.SimulatorEngine, currentState, {
        n, sigma,
        onProgress: (d, tot) => { btn.textContent = `계산 중… ${Math.round((d / tot) * 100)}%`; },
      });
      mcKey = key;
      const pctTxt = (r.successRate * 100).toFixed(r.successRate === 1 || r.successRate === 0 ? 0 : 1);
      const tone = r.successRate >= 0.9 ? "pos" : r.successRate >= 0.7 ? "" : "neg";
      const f = r.finalFinancial;
      out.innerHTML = `
        <div class="mc-head">
          <div class="mc-big ${tone}">${pctTxt}%</div>
          <div>종료 나이(${r.ages[r.ages.length - 1]}세)까지 금융자산이 유지될 확률${currentState.target.enabled ? " (목표 생활비 미달 없음 포함)" : ""}
            <div class="hint">${r.n.toLocaleString()}회 · 연 변동성 ${(r.sigma * 100).toFixed(0)}% · 현재가치 기준${r.depletionCount ? ` · 소진 ${r.depletionCount}회(중앙 ${r.medianDepletionAge}세)` : ""}</div></div>
        </div>
        <div class="table-wrapper"><table class="sim-table"><thead><tr><th>종료 시점 금융자산 (백만원)</th><th>하위 10%</th><th>중앙값</th><th>상위 10%</th></tr></thead>
          <tbody><tr><td style="text-align:left">현재가치</td><td>${f.p10.toFixed(0)}</td><td><strong>${f.p50.toFixed(0)}</strong></td><td>${f.p90.toFixed(0)}</td></tr></tbody></table></div>
        <div class="mc-charts">
          <div><h3>금융자산 잔액 (중앙값과 10~90% 범위)</h3>${mcFanSvg(r.ages, r.balanceBand, "#10b981", "금융자산 잔액")}</div>
          <div><h3>월 실수령액 (중앙값과 10~90% 범위)</h3>${mcFanSvg(r.ages, r.netBand, "#38bdf8", "월 실수령액")}</div>
        </div>
        <p class="hint">주식형 자산(주식, 계좌형 연금의 성장형 비중)의 연 수익률에 정규분포 무작위 충격을 더했습니다. 평균 수익률은 입력값이고, 개인연금·국민연금·주택은 변동하지 않습니다. 변동성이 클수록 중앙값이 기준 결과보다 낮아지는데(변동성 손실), 이는 정상입니다. 같은 입력은 항상 같은 결과가 나옵니다(고정 시드).</p>`;
    } catch (e) {
      out.innerHTML = '<p class="hint">계산 중 오류가 발생했습니다: ' + esc(e.message) + "</p>";
    } finally {
      mcRunning = false;
      btn.disabled = false;
      btn.textContent = "▶ 다시 실행";
    }
  }

  // ---- 위험 시나리오 점검 ----
  let riskRunning = false, riskKey = null;
  async function runRiskUi() {
    if (riskRunning) return;
    const out = document.getElementById("riskBody");
    const btn = document.getElementById("riskRun");
    riskRunning = true;
    btn.disabled = true;
    const key = JSON.stringify(currentState);
    try {
      const r = await window.SimulatorAnalysis.runRiskScenarios(window.SimulatorEngine, currentState, {
        onProgress: (p) => { btn.textContent = `계산 중… ${Math.round(p * 100)}%`; },
      });
      riskKey = key;
      const t = currentState.target;
      const unit = `${t.measure === "net" ? "세후" : "세전"}·${t.basis === "real" ? "현재가치" : "명목"}`;
      const man = (v) => `${Math.round(v * 100).toLocaleString("ko-KR")}만원`;
      const sgn = (v, f) => `${v >= 0 ? "+" : "−"}${f(Math.abs(v))}`;
      const cls = (v, eps) => (Math.abs(v) < eps ? "" : v > 0 ? "pos" : "neg");
      const base = r.rows[0];
      const lede = r.rows.slice(1).reduce((a, b) => (b.safeDelta < a.safeDelta ? b : a), r.rows[1]);
      out.innerHTML = `
        <p>지금 자산으로 지킬 수 있는 월 생활비(${unit})는 기준 <strong>${man(base.safeMonthly)}</strong>입니다. 가장 크게 줄이는 위험은 <strong>${esc(lede.label)}</strong>(${esc(lede.note)})로 <strong>${man(lede.safeMonthly)}</strong>까지 낮아집니다(${sgn(lede.safeDelta, man)}).</p>
        <div class="table-wrapper"><table class="sim-table"><thead><tr>
          <th>시나리오</th><th>가정</th><th>자산 소진</th><th>목표 미달</th><th>종료 금융자산(백만원)</th><th>지킬 수 있는 월 생활비</th><th>기준 대비</th></tr></thead><tbody>
          ${r.rows.map((x) => `<tr><td><strong>${esc(x.label)}</strong></td><td style="text-align:left">${esc(x.note)}</td>
            <td>${x.depletionAge ? x.depletionAge + "세" : "유지"}</td>
            <td>${x.shortfallYears ? x.shortfallYears + "년 (" + x.firstShortfallAge + "세~)" : "없음"}</td>
            <td>${x.finalFinancial.toFixed(0)}</td>
            <td><strong>${man(x.safeMonthly)}</strong></td>
            <td class="${cls(x.safeDelta, 0.005)}">${x.key === "base" ? "—" : sgn(x.safeDelta, man)}</td></tr>`).join("")}
        </tbody></table></div>
        <p class="hint">"같은 하락이 나중에"와 비교하면 같은 충격이라도 퇴직 직후에 오면 훨씬 불리한 <strong>순서 위험</strong>을 볼 수 있습니다. 충격은 주식형 자산(주식, 계좌형 연금의 성장형 비중)의 연 수익률에 더한 값이며 개인연금·국민연금·주택은 변동하지 않습니다. "지킬 수 있는 월 생활비"는 목표 생활비 방식으로 시작 나이부터 종료 나이까지 매년 채울 수 있는 최대 금액입니다. 같은 입력은 항상 같은 결과가 나옵니다.</p>`;
    } catch (e) {
      out.innerHTML = '<p class="hint">계산 중 오류가 발생했습니다: ' + esc(e.message) + "</p>";
    } finally {
      riskRunning = false;
      btn.disabled = false;
      btn.textContent = "▶ 다시 실행";
    }
  }
  // ---- 주택 활용 비교 ----
  let hsRunning = false, hsKey = null;
  async function runHousingUi() {
    if (hsRunning) return;
    const out = document.getElementById("hsBody");
    const btn = document.getElementById("hsRun");
    const v = (id) => Number(document.getElementById(id).value);
    hsRunning = true;
    btn.disabled = true;
    const key = JSON.stringify(currentState);
    try {
      const r = await window.SimulatorAnalysis.compareHousing(window.SimulatorEngine, currentState, {
        saleAge: v("hsAge"), downsizeRatio: v("hsRatio"), rentMonthly: v("hsRent") / 100, depositRatio: v("hsDeposit"),
        onProgress: (p) => { btn.textContent = `계산 중… ${Math.round(p * 100)}%`; },
      });
      hsKey = key;
      if (!r) { out.innerHTML = '<p class="hint">거주주택 카드가 꺼져 있습니다. 아래 자산 카드에서 "거주주택"을 켠 뒤 실행하세요.</p>'; return; }
      const t = currentState.target;
      const unit = `${t.measure === "net" ? "세후" : "세전"}·${t.basis === "real" ? "현재가치" : "명목"}`;
      const man = (x) => `${Math.round(x * 100).toLocaleString("ko-KR")}만원`;
      const eok = (x) => `${Math.round(x).toLocaleString("ko-KR")}`;
      const label = (k) => (r.rows.find((x) => x.key === k) || {}).label;
      const sgn = (x, f) => `${x >= 0 ? "+" : "−"}${f(Math.abs(x))}`;
      const cls = (x, eps) => (Math.abs(x) < eps ? "" : x > 0 ? "pos" : "neg");
      out.innerHTML = `
        <p>지킬 수 있는 월 생활비(${unit})가 가장 큰 방법은 <strong>${esc(label(r.bestSafe))}</strong>, 종료 시점 순자산이 가장 큰 방법은 <strong>${esc(label(r.bestWealth))}</strong>입니다. 두 기준이 다르면 "생활비 여유"와 "물려줄 자산" 중 무엇을 더 중시하는지에 따라 선택이 달라집니다.</p>
        <div class="table-wrapper"><table class="sim-table"><thead><tr>
          <th>방법</th><th>가정</th><th>자산 소진</th><th>목표 미달</th><th>종료 금융자산</th><th>종료 순자산(주택 포함)</th><th>지킬 수 있는 월 생활비</th><th>기준 대비</th></tr></thead><tbody>
          ${r.rows.map((x) => `<tr><td><strong>${esc(x.label)}</strong></td><td style="text-align:left">${esc(x.note)}</td>
            <td>${x.depletionAge ? x.depletionAge + "세" : "유지"}</td>
            <td>${x.shortfallYears ? x.shortfallYears + "년 (" + x.firstShortfallAge + "세~)" : "없음"}</td>
            <td>${eok(x.finalFinancial)}</td><td>${eok(x.finalNetWorth)}</td>
            <td><strong>${man(x.safeMonthly)}</strong></td>
            <td class="${cls(x.safeDelta, 0.005)}">${x.key === "keep" ? "—" : sgn(x.safeDelta, man)}</td></tr>`).join("")}
        </tbody></table></div>
        <p class="hint">금액 단위 백만원(현재가치). 주택연금은 대출잔액이 누적되어 종료 순자산(주택가치 − 대출잔액)이 줄어드는 대신 평생 월 지급을 받습니다. 다운사이징·월세 전환은 매각 대금이 주식 투자 계좌로 들어가 수익을 내는 것으로 계산하며, 이사 비용은 거래비용 비율로만 반영합니다. 주택 가격 변동·월세 인상·주거 안정성(이사 부담, 집값 하락 위험)은 숫자에 담기지 않으니 함께 판단하세요. 매각 후 월세의 보증금은 종료 나이에 돌려받는 것으로 계산합니다.</p>`;
    } catch (e) {
      out.innerHTML = '<p class="hint">계산 중 오류가 발생했습니다: ' + esc(e.message) + "</p>";
    } finally {
      hsRunning = false;
      btn.disabled = false;
      btn.textContent = "▶ 다시 실행";
    }
  }
  function markHousingStale() {
    const note = document.getElementById("hsStale");
    if (note) note.hidden = !(hsKey && hsKey !== JSON.stringify(currentState));
  }

  function markRiskStale() {
    const note = document.getElementById("riskStale");
    if (note) note.hidden = !(riskKey && riskKey !== JSON.stringify(currentState));
  }

  function markMcStale() {
    const note = document.getElementById("mcStale");
    if (note) note.hidden = !(mcKey && mcKey !== JSON.stringify(currentState));
  }

  // ---- 가이드 사례 배너 ----
  let activeCase = null;
  let activeWizard = false; // 마법사/공유 링크로 연 '보기 전용' 화면 여부
  let importInfo = { title: "🚀 시작 마법사 결과", desc: "입력하신 답으로 채운 화면입니다.", scn: "시작 마법사 결과", used: "시작 마법사 설정", link: '<a href="wizard.html">답변 수정</a>' };
  function renderWizardBanner(box) {
    box.hidden = false;
    box.innerHTML = `<div><strong>${importInfo.title}</strong>
      <p>${importInfo.desc} 값은 자유롭게 바꿔 볼 수 있고, <b>내 기존 작업 상태는 보존</b>됩니다(아직 저장되지 않았습니다).</p>
      <p><button type="button" class="btn btn-primary" id="wzUse">이 설정을 내 작업으로 사용</button>
         <button type="button" class="btn" id="wzSaveScn">시나리오로 저장</button>
         ${importInfo.link}</p></div>
      <button type="button" class="btn" id="wzClose" aria-label="안내 닫기">✕</button>`;
    document.getElementById("wzClose").addEventListener("click", () => { box.hidden = true; });
    document.getElementById("wzSaveScn").addEventListener("click", () => {
      const inp = document.getElementById("presetNameInput");
      if (inp) { inp.value = importInfo.scn; document.getElementById("btnSavePreset").click(); }
    });
    document.getElementById("wzUse").addEventListener("click", () => {
      if (!window.confirm("현재 저장된 작업 상태를 이 설정으로 바꿉니다. 계속할까요?\n(기존 작업을 남기려면 먼저 상단 '상태 파일 내보내기'로 백업하거나, '시나리오로 저장'을 누르세요.)")) return;
      ephemeralView = false;
      activeWizard = false;
      scheduleAutoSave();
      box.hidden = true;
      setSaveStatus(`${importInfo.used}을(를) 내 작업으로 저장했습니다`);
    });
  }

  function renderCaseBanner(sim) {
    const box = document.getElementById("caseBanner");
    if (!box) return;
    if (activeWizard) { if (box.dataset.wz !== "1") { box.dataset.wz = "1"; renderWizardBanner(box); } return; }
    if (!activeCase) { box.hidden = true; return; }
    const total = sim.yearlyRecords.reduce((a, r) => a + r.tax * 12, 0);
    const match = activeCase.expectTotalTax !== undefined && Math.abs(total - activeCase.expectTotalTax) < 0.005;
    let resultLine;
    if (typeof activeCase.check === "function") {
      const chk = activeCase.check(sim);
      resultLine = `이 시뮬레이션: <strong>${esc(chk.text)}</strong> ${chk.ok ? "✓ 일치" : "(값을 바꾸면 달라집니다)"}`;
    } else {
      resultLine = `이 시뮬레이션의 총 연금소득세: <strong>${Math.round(total * 100) / 100}백만원 (${Math.round(total * 100)}만원)</strong>${
        activeCase.expectTotalTax !== undefined ? ` · 가이드 ${Math.round(activeCase.expectTotalTax * 100)}만원 ${match ? "✓ 일치" : "(값을 바꾸면 달라집니다)"}` : ""}`;
    }
    box.hidden = false;
    box.innerHTML = `<div><strong>📘 가이드 사례: ${esc(activeCase.title)}</strong>
      <p>${esc(activeCase.desc)}</p>
      <p>${resultLine}</p>
      <p><a href="${activeCase.guide}">가이드 해당 부분 보기</a>${activeCase.compare ? ` · <a href="compare.html?cases=${activeCase.compare}">사례 나란히 비교</a>` : ""}</p></div>
      <button type="button" class="btn" id="caseClose" aria-label="사례 안내 닫기">✕</button>`;
    document.getElementById("caseClose").addEventListener("click", () => { activeCase = null; box.hidden = true; });
  }

  // ---- 소득대체율 KPI ----
  function renderReplacement() {
    const el = document.getElementById("kpiReplacement");
    const sub = document.getElementById("kpiReplacementSub");
    if (!el || !window.SimulatorAnalysis) return;
    let r;
    try { r = window.SimulatorAnalysis.incomeReplacement(window.SimulatorEngine, currentState); } catch (_) { r = { ok: false, reason: "계산할 수 없습니다." }; }
    if (!r.ok) {
      el.textContent = "계산 불가";
      sub.textContent = r.reason;
      return;
    }
    const pct = (v) => (v === null || v === undefined ? "-" : Math.round(v * 100) + "%");
    el.textContent = `세후 ${pct(r.netRatio)} · 세전 ${pct(r.grossRatio)}`;
    const pts = [65, 75, 85].filter((k) => r.at[k]).map((k) => `${k}세 ${pct(r.at[k].net)}`).join(" · ");
    sub.textContent = `${r.retireAge}세 은퇴 직전 월 급여 ${fmtKoreanMoneyHint(r.refGross)}(오늘 돈 가치) 대비 은퇴 후 평균${pts ? " · 세후 " + pts : ""}`;
  }

  function performRenderNow() {
    renderRafId = null;
    latestSimResult = window.SimulatorEngine.runSimulation(currentState);
    renderConclusion(latestSimResult);
    renderPlanSignal(latestSimResult);
    updateOptionBadges(false);
    renderKpisAndTable(latestSimResult);
    drawCifChart(latestSimResult);
    drawBalanceChart(latestSimResult);
    renderWarnings(latestSimResult);
    scheduleStress();
    renderPrintSummary();
    scheduleStrategies();
    scheduleIsaCompare();
    scheduleNp();
    markMcStale();
    markRiskStale();
    markHousingStale();
    renderCaseBanner(latestSimResult);
    renderReplacement();
  }

  // 낮/밤 모드를 바꾸면 캔버스 그래프를 새 색으로 다시 그립니다.
  window.addEventListener("themechange", () => recalculateAndRender(true));

  function recalculateAndRender(immediate = false) {
    if (immediate) {
      if (renderRafId) cancelAnimationFrame(renderRafId);
      performRenderNow();
      return;
    }
    if (renderRafId) return;
    renderRafId = requestAnimationFrame(performRenderNow);
  }

  // =========================================================================
  // 상단 버튼 및 이벤트 리스너 초기화
  // =========================================================================

  function initEventListeners() {
    document
      .getElementById("btnSavePreset")
      .addEventListener("click", handleSavePreset);

    document
      .getElementById("presetNameInput")
      .addEventListener("keydown", (e) => {
        if (e.key === "Enter") handleSavePreset();
      });

    // 명목가치 / 현재가치 토글
    const valToggle = document.getElementById("valueModeToggle");
    valToggle.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      currentState.meta.valueMode = btn.dataset.mode;
      syncTopSegmentButtons();
      recalculateAndRender();
      scheduleAutoSave();
    });

    // 연단위 / 월단위 토글
    const intToggle = document.getElementById("intervalModeToggle");
    intToggle.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      currentState.meta.chartInterval = btn.dataset.interval;
      syncTopSegmentButtons();
      recalculateAndRender();
      scheduleAutoSave();
    });

    // 보조 차트 거주주택 시세 포함 체크박스
    const chkHouse = document.getElementById("chkShowHouseInBalanceChart");
    chkHouse.addEventListener("change", () => {
      showHouseInBalanceChart = chkHouse.checked;
      if (latestSimResult) drawBalanceChart(latestSimResult);
    });

    // 상태 파일(.json) 내보내기
    const btnCsv = document.getElementById("btnExportCsv");
    if (btnCsv) {
      btnCsv.addEventListener("click", () => {
        const table = document.querySelector(".sim-table");
        if (!table) return;
        const esc = (t) => '"' + t.replace(/\s+/g, " ").trim().replace(/"/g, '""') + '"';
        const rows = [...table.querySelectorAll("tr")].map((tr) =>
          [...tr.children].map((c) => esc(c.textContent)).join(",")
        );
        const blob = new Blob(["\ufeff" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "cif_yearly_table.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    }

    document.getElementById("btnExportJson").addEventListener("click", () => {
      const exportPayload = {
        exportedAt: new Date().toISOString(),
        lastState: {
          updatedAt: new Date().toISOString(),
          state: currentState,
        },
        presets: savedPresets,
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `노후현금흐름_시뮬레이션_백업_${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSaveStatus("JSON 상태 파일 내보내기 완료");
    });

    // 상태 파일(.json) 불러오기
    const fileInput = document.getElementById("fileImportJson");
    fileInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);

        if (parsed.lastState || parsed.state || parsed.meta) {
          const st = parsed.lastState
            ? parsed.lastState.state || parsed.lastState
            : parsed.state || parsed;
          currentState = mergeWithDefaultState(st);
        }
        if (Array.isArray(parsed.presets) && parsed.presets.length > 0) {
          savedPresets = parsed.presets;
        }

        if (serverAvailable) {
          try {
            const res = await fetch("/api/presets/import", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                lastState: currentState,
                presets: savedPresets,
              }),
            });
            if (res.ok) {
              const d = await res.json();
              if (d.presets) savedPresets = d.presets;
            }
          } catch (_) { }
        }

        rebuildAllControls();
        recalculateAndRender();
        scheduleAutoSave();
        setSaveStatus("JSON 파일에서 상태 복원 완료");
      } catch (err) {
        alert("JSON 파일 형식이 올바르지 않습니다: " + err.message);
      } finally {
        fileInput.value = "";
      }
    });

    // 기본값 초기화
    document
      .getElementById("btnResetDefault")
      .addEventListener("click", () => {
        if (
          !confirm(
            "현재 조절한 변수들을 기본 초기값으로 되돌리시겠습니까? (저장해둔 프리셋 목록은 유지됩니다.)"
          )
        ) {
          return;
        }
        currentState = window.SimulatorEngine.createDefaultState();
        rebuildAllControls();
        recalculateAndRender();
        scheduleAutoSave();
        setSaveStatus("기본 초기값으로 복원됨");
      });

    // 창 크기 조절 시 캔버스 다시 그리기
    window.addEventListener("resize", () => {
      if (latestSimResult) {
        drawCifChart(latestSimResult);
        drawBalanceChart(latestSimResult);
      }
    });

    bindChartTooltips();

    const pb = document.getElementById("btnPrintReport");
    if (pb) pb.addEventListener("click", printReport);
    window.addEventListener("beforeprint", () => {
      renderPrintSummary();
      const spp = document.getElementById("stressPanel");
      if (spp && !spp.open) { spp.open = true; renderStress(); }
    });

    const rph = document.getElementById("kpiReplacementHelp");
    if (rph) rph.addEventListener("click", () => {
      const pop = document.getElementById("kpiReplacementPop");
      pop.hidden = !pop.hidden;
      rph.setAttribute("aria-expanded", String(!pop.hidden));
    });
    const rvb = document.getElementById("reverseRun");
    if (rvb) rvb.addEventListener("click", runReverseUi);
    const rvp = document.getElementById("reversePanel");
    if (rvp) rvp.addEventListener("toggle", () => {
      const ri = document.getElementById("reverseTarget");
      if (rvp.open && ri && !ri.dataset.touched) ri.value = currentState.target.netMonthly;
    });
    const rvi = document.getElementById("reverseTarget");
    if (rvi) rvi.addEventListener("input", () => { rvi.dataset.touched = "1"; });
    const mcb = document.getElementById("mcRun");
    if (mcb) mcb.addEventListener("click", runMonteCarloUi);
    const hsb = document.getElementById("hsRun");
    if (hsb) hsb.addEventListener("click", runHousingUi);
    const rkb = document.getElementById("riskRun");
    if (rkb) rkb.addEventListener("click", runRiskUi);
    const npp = document.getElementById("npPanel");
    if (npp) {
      npp.addEventListener("toggle", () => { if (npp.open) renderNpPanel(); });
      const nb = document.getElementById("npBasis");
      if (nb) nb.addEventListener("change", renderNpPanel);
    }
    setupCollapsiblePanels();
    // 헤더 '⋯ 더보기' 메뉴: 바깥을 누르거나 Esc를 누르면 닫힘
    const more = document.querySelector(".more-actions");
    if (more) {
      document.addEventListener("click", (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && more.open) { more.open = false; more.querySelector("summary").focus(); } });
      more.querySelector(".more-menu").addEventListener("click", (e) => { if (e.target.closest("button")) more.open = false; });
    }
    // 주소의 #패널id 로 분석 패널을 바로 열기 (예: simulation.html#npPanel)
    const hid = location.hash.slice(1);
    const hp = hid ? document.getElementById(hid) : null;
    if (hp && hp.tagName === "DETAILS") {
      hp.open = true;
      setTimeout(() => hp.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
    }
    const isp = document.getElementById("isaPanel");
    if (isp) isp.addEventListener("toggle", () => { if (isp.open) renderIsaCompare(); });
    const stp = document.getElementById("strategyPanel");
    if (stp) stp.addEventListener("toggle", () => { if (stp.open) renderStrategies(); });

    const sp = document.getElementById("stressPanel");
    if (sp) sp.addEventListener("toggle", () => { if (sp.open) renderStress(); });
  }

  // 공유 링크(#s=...)를 읽어 보기 전용으로 엽니다. 페이지 로드와 같은 문서 안의 해시 변경(링크를 같은 탭에 붙여넣기) 모두에서 호출됩니다.
  async function handleShareHash() {
    try {
      const sh = window.SimulatorShare;
      const hp = sh ? sh.parseHash(location.hash) : {};
      if (!hp.s) return;
      try {
        const st = await sh.decodeState(hp.s, window.SimulatorEngine.createDefaultState());
        currentState = mergeWithDefaultState(deepClone(st));
        importInfo = { title: "🔗 공유받은 설정", desc: "링크로 받은 설정입니다. 보낸 분의 가정과 입력값이므로 숫자의 근거를 직접 확인하세요.", scn: "공유받은 설정", used: "공유받은 설정", link: "" };
        activeWizard = true;
        ephemeralView = true;
        const box = document.getElementById("caseBanner");
        if (box) box.dataset.wz = "";
        rebuildAllControls();
        recalculateAndRender(true);
        setSaveStatus("공유받은 설정 (보기 전용 · 내 작업 상태는 보존됨)");
      } catch (err) {
        const box = document.getElementById("caseBanner");
        if (box) { box.hidden = false; box.innerHTML = `<div><strong>⚠️ 공유 링크를 열 수 없습니다</strong><p>${esc(err.message)}</p></div>`; }
      }
    } catch (_) {}
  }

  // ---- 공유 링크 ----
  function initShareDialog() {
    const btn = document.getElementById("btnShare");
    const dlg = document.getElementById("shareDialog");
    if (!btn || !dlg || !window.SimulatorShare) return;
    const out = document.getElementById("shareUrl");
    const info = document.getElementById("shareInfo");
    const title = document.getElementById("shareTitle");
    let current = "";
    const build = async () => {
      info.textContent = "링크를 만드는 중…";
      out.value = "";
      try {
        const enc = await window.SimulatorShare.encodeState(currentState, window.SimulatorEngine.createDefaultState(), { includeTitle: title.checked });
        current = `${location.origin === "null" ? "" : location.origin}${location.pathname}#s=${enc}`;
        out.value = current;
        const n = current.length;
        info.innerHTML = `길이 ${n.toLocaleString("ko-KR")}자` + (n > 8000 ? ' <b class="neg">— 일부 메신저에서 잘릴 수 있습니다. 설정이 많으니 "상태 파일 내보내기"를 권합니다.</b>' : n > 2000 ? " — 긴 편입니다. 문자 메시지에서는 잘릴 수 있으니 메신저·이메일로 보내세요." : " — 짧아서 어디로든 보낼 수 있습니다.");
        const sb = document.getElementById("shareNative");
        if (sb) sb.hidden = typeof navigator.share !== "function";
      } catch (err) {
        info.textContent = "링크를 만들 수 없습니다: " + err.message;
      }
    };
    btn.addEventListener("click", () => { if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", ""); build(); });
    title.addEventListener("change", build);
    document.getElementById("shareClose").addEventListener("click", () => dlg.close());
    out.addEventListener("focus", () => out.select());
    document.getElementById("shareCopy").addEventListener("click", async () => {
      if (!current) return;
      try { await navigator.clipboard.writeText(current); info.textContent = "✅ 링크를 복사했습니다."; }
      catch (_) { out.focus(); out.select(); document.execCommand && document.execCommand("copy"); info.textContent = "링크를 선택했습니다. 복사(Ctrl+C)하세요."; }
    });
    const nat = document.getElementById("shareNative");
    if (nat) nat.addEventListener("click", () => { if (current) navigator.share({ title: "노후 현금흐름 시뮬레이션 설정", url: current }).catch(() => {}); });
  }

  // 앱 시작
  window.addEventListener("DOMContentLoaded", async () => {
    await bootstrapStateAndPresets();
    rebuildAllControls();
    initEventListeners();
    initShareDialog();
    recalculateAndRender();

    await handleShareHash();
    window.addEventListener("hashchange", () => { handleShareHash(); });

    // 시작 마법사 결과: simulation.html?wizard=1 → 마법사가 만든 상태를 보기 전용으로 열기(내 작업 상태는 보존)
    try {
      if (new URLSearchParams(location.search).get("wizard") === "1") {
        const raw = localStorage.getItem("fi_cif_wizard_state_v1");
        if (raw) {
          currentState = mergeWithDefaultState(deepClone(JSON.parse(raw)));
          importInfo = { title: "🚀 시작 마법사 결과", desc: "입력하신 답으로 채운 화면입니다.", scn: "시작 마법사 결과", used: "시작 마법사 설정", link: '<a href="wizard.html">답변 수정</a>' };
          activeWizard = true;
          ephemeralView = true;
          rebuildAllControls();
          recalculateAndRender(true);
          setSaveStatus("시작 마법사 결과 (보기 전용 · 내 작업 상태는 보존됨)");
        }
      }
    } catch (_) {}

    // 딥링크: simulation.html?case=pension-55 → 학습 자료의 사례를 시뮬레이션으로 재현
    try {
      const cid = new URLSearchParams(location.search).get("case");
      const c = cid && window.SimulatorCases ? window.SimulatorCases.get(cid) : null;
      if (c) {
        currentState = mergeWithDefaultState(deepClone(c.build(window.SimulatorEngine)));
        activeCase = c;
        ephemeralView = true;
        rebuildAllControls();
        recalculateAndRender(true);
        setSaveStatus(`가이드 사례 '${c.title}' (보기 전용 · 내 작업 상태는 보존됨)`);
      }
    } catch (_) {}

    // 딥링크: simulation.html?preset=2 → 이름이 "2."로 시작하는 프리셋을 자동 적용
    try {
      const want = new URLSearchParams(location.search).get("preset");
      if (want && Array.isArray(savedPresets)) {
        const hit = savedPresets.find((p) => String(p.name).startsWith(want + "."));
        if (hit) {
          currentState = mergeWithDefaultState(deepClone(hit.state));
          ephemeralView = true;
          rebuildAllControls();
          recalculateAndRender();
          setSaveStatus(`'${hit.name}' 불러옴 (보기 전용 · 내 작업 상태는 보존됨)`);
        }
      }
    } catch (_) {}
  });
})();

