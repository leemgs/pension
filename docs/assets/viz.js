/* pension 시각화 레이어: 페이지별 한눈에 보기 대시보드 + 표 자동 막대그래프 + 출처 패널.
   모든 수치는 각 페이지 본문에 이미 실린 값만 사용하고, 출처·확인 상태를 캡션에 표기합니다.
   본문이 "확인 필요·2차 자료·일부 미확정"으로 표시한 값은 캡션에도 그대로 적습니다. */
(function () {
  "use strict";
  // Read only known financial table cells. Never infer a number from arbitrary prose.
  function moneyCell(text) {
    var m = String(text).trim().match(/^([+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?:만원)?(?:\s*⚠️?)?$/u);
    if (!m) return null;
    var n = Number(m[1].replace(/,/g, "").replace("−", "-"));
    return Number.isFinite(n) ? n : null;
  }
  function extent(values) {
    var lo = Math.min.apply(null, [0].concat(values)), hi = Math.max.apply(null, [0].concat(values));
    if (hi === lo) hi = lo + 1;
    return [lo, hi];
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { moneyCell: moneyCell, extent: extent };
  if (typeof document === "undefined" || !document.querySelector) return;
  var page = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "") || "index";
  function el(html) { var d = document.createElement("section"); d.className = "viz"; d.innerHTML = html; return d; }
  function src(t) { return '<p class="viz-src"><b>출처·근거</b> · ' + t + " 결정 전 공식 자료·최신 고시를 확인하세요. 결과는 참고용 추정치이며 세무·재무 자문이 아닙니다.</p>"; }
  function flow(steps) {
    return '<div class="viz-flow">' + steps.map(function (s, i) {
      return (i ? '<div class="viz-arrow" aria-hidden="true">→</div>' : "") +
        '<div class="viz-step' + (s[2] ? " hot" : "") + '"><b>' + s[0] + "</b><span>" + s[1] + "</span></div>";
    }).join("") + "</div>";
  }
  function bars(rows, max) {
    max = max || Math.max.apply(null, rows.map(function (r) { return r[1]; }));
    return '<div class="viz-bars">' + rows.map(function (r) {
      return '<div class="viz-bar"><span>' + r[0] + '</span><div class="viz-track"><div class="viz-fill' + (r[3] ? " warn" : "") +
        '" style="width:' + Math.max(0, Math.min(100, max > 0 ? r[1] / max * 100 : 0)) + '%"></div></div><span class="viz-val">' + r[2] + "</span></div>";
    }).join("") + "</div>";
  }
  function tl(years) {
    return '<div class="viz-tl">' + years.map(function (y) {
      return '<div class="yr' + (y[2] ? " hot" : "") + '"><b>' + y[0] + "</b>" + y[1] + "</div>";
    }).join("") + "</div>";
  }
  function kpis(items) {
    return '<div class="viz-grid">' + items.map(function (k) {
      return '<div class="viz-kpi"><div class="n">' + k[0] + '</div><div class="l">' + k[1] + "</div></div>";
    }).join("") + "</div>";
  }
  /* 도넛: parts = [[라벨, 값, 표시값, 색상], ...], center = 가운데 문구 */
  function donut(parts, center) {
    var total = parts.reduce(function (a, p) { return a + p[1]; }, 0), acc = 0, stops = [];
    parts.forEach(function (p) {
      var from = acc / total * 360; acc += p[1];
      stops.push(p[3] + " " + from.toFixed(1) + "deg " + (acc / total * 360).toFixed(1) + "deg");
    });
    return '<div class="viz-donutwrap"><div class="viz-donut" role="img" aria-label="' +
      parts.map(function (p) { return p[0] + " " + p[2]; }).join(", ") +
      '" style="background:conic-gradient(' + stops.join(",") + ')"><i>' + center + '</i></div><div class="viz-legend">' +
      parts.map(function (p) { return "<div><s style=\"background:" + p[3] + '"></s>' + p[0] + " · <b>" + p[2] + "</b></div>"; }).join("") +
      "</div></div>";
  }

  var D = {
    "index": function () { return "<h2>🧭 한눈에 보기 — 노후 현금흐름의 큰 그림</h2>" +
      '<p class="viz-sub">소득원이 바뀌는 나이와, 넘으면 세금·보험료가 달라지는 기준선만 먼저 봅니다.</p>' +
      kpis([["55세", "연금계좌(IRP·연금저축) 수령 시작"], ["65세", "국민연금·기초연금 (1969년생 이후)"], ["연 1,500만 원", "사적연금 과세 기준선"], ["연 2,000만 원", "금융소득 종합과세 기준선"]]) +
      "<h3>소득원 파이프라인</h3>" + flow([["근로소득", "퇴직 전까지"], ["연금계좌·배당", "55세부터 인출 가능"], ["국민연금", "65세부터 (1969년생 이후)"], ["주택연금", "선택 · 비과세로 모델링", 1]]) +
      "<h3>나이 타임라인</h3>" + tl([["55세", "연금계좌 수령 시작"], ["60세", "국민연금 조기 수령 최초(감액)"], ["65세", "국민연금 정상 수급 · 기초연금", 1], ["70세", "주택연금 가입 예시 나이"]]) +
      src("홈·브리지·연말 점검·시작 마법사 본문 기준. 국민연금 수급연령은 출생연도별로 다르므로 국민연금공단에서 본인 기준을 확인하세요."); },
    "simulation": function () { return "<h2>📊 한눈에 보기 — 이 화면이 계산하는 것</h2>" +
      flow([["8개 소득원 입력", "근로·국민연금·DC·IRP·연금저축·개인연금·주식·주택연금"], ["세금·건보료 차감", "소득세·건강보험·장기요양"], ["월 실수령액(CIF)", "나이별 막대 + 실수령 선", 1], ["잔액·목표 점검", "자산 소진 시점·목표 생활비"]]) +
      kpis([["백만 원", "모든 입력 단위 (1.5 = 150만 원)"], ["연 1,500만 원", "사적연금: 초과 시 16.5% 분리 vs 종합"], ["연 2,000만 원", "금융소득: 초과분 종합과세"], ["2024~2027년", "보험료율 기준 연도 (2027 일부 미확정)"]]) +
      src("시뮬레이션·사용 가이드·가정·세법 기준 본문 기준. 입력 가정·기준 연도에 따라 결과가 달라집니다."); },
    "wizard": function () { return "<h2>🚀 한눈에 보기 — 마법사 4단계</h2>" +
      flow([["1. 나이와 소득", "은퇴 나이·급여"], ["2. 연금과 금융자산", "국민연금·DC/IRP·연금저축·ISA"], ["3. 집과 목표", "주택·목표 생활비·투자 성향"], ["4. 확인하고 시작", "보기 전용으로 열림", 1]]) +
      kpis([["만원", "마법사 입력 단위"], ["65세", "국민연금 (1969년생 이후)"], ["64세", "국민연금 (1965~68년생)"], ["90세 이상", "권장 계산 종료 나이"]]) +
      src("시작 마법사 본문 기준. 기존 작업 상태는 보존되며, 모르는 값은 대략으로 넣고 나중에 고칠 수 있습니다."); },
    "scenarios": function () { return "<h2>🗂️ 한눈에 보기 — 기본 프리셋 3종</h2>" +
      "<h3>표준 균형 플랜 개시 나이</h3>" + bars([["사적연금·주식배당 개시", 60, "60세"], ["국민연금", 65, "65세"], ["주택연금", 70, "70세"]], 70) +
      kpis([["표준 균형", "60→65→70세 단계별"], ["배당·연금 조기은퇴", "56세 조기은퇴"], ["연기연금+주택연금", "국민연금 68세 연기"]]) +
      kpis([["+21.6%", "68세 연기 시 증액 (프리셋 3 설명)"], ["32종", "가이드 사례 재현 (README 기준)"]]) +
      src("시나리오 페이지 본문·README 기준. 프리셋은 예시 가정이며 개인 상황에 맞게 값을 바꿔 보세요."); },
    "compare": function () { return "<h2>⚖️ 한눈에 보기 — 비교 읽는 법</h2>" +
      flow([["시뮬레이션에서 저장", "이름 붙여 보관"], ["비교할 안 선택", "나란히 배치"], ["월 실수령액 추이", "현재가치 기준"], ["금융자산 잔액 추이", "초록색이 유리한 값", 1]]) +
      src("시나리오 비교 본문 기준. 모든 금액은 현재가치(물가할인)·백만 원 단위입니다."); },
    "overview": function () { return "<h2>🗺️ 한눈에 보기 — 기준값이 흐르는 길</h2>" +
      flow([["공식 발표·고시", "복지부·공단·노동부"], ["taxrates.js", "연도별 기준값 한곳"], ["만료 점검", "CI 테스트·화면 경고"], ["각 계산 화면", "엔진·건보·연말 점검 반영", 1]]) +
      src("한눈에 보기 본문 기준. 기준값은 taxrates.js 한 곳만 고치면 모든 화면에 반영되며, 발표 전 값은 가정값으로 표시됩니다."); },
    "retire-plan": function () { return "<h2>📆 한눈에 보기 — 놓치면 안 되는 기한</h2>" +
      tl([["퇴직 다음 날부터", "실업급여 신청 가능 기간 12개월", 1], ["퇴직 후 36개월", "건강보험 임의계속가입 적용 기간"], ["65세 생일 달 한 달 전", "기초연금 신청 시작"], ["65세", "국민연금 지급 (1969년생 이후)"]]) +
      flow([["생년월·퇴직일 입력", "만 60세 말일이 기본값"], ["날짜순 할 일", "기한 자동 계산"], ["달력·인쇄", ".ics / PDF"], ["금액 계산", "시뮬레이션으로 연결", 1]]) +
      src("정년 준비 일정 본문 기준(일반 기준 예상일). 실제 기한·자격은 국민연금공단(1355)·고용센터(1350)·건강보험공단(1577-1000)에서 확인하세요."); },
    "year-end": function () { return "<h2>📅 한눈에 보기 — 12월 31일 전 4가지 점검</h2>" +
      flow([["① 세액공제 한도", "연금저축 600 + 합산 900만 원"], ["② ISA 만기 이전", "60일 안에 이전 시 추가 공제"], ["③ 금융소득 기준선", "연 2,000만 원"], ["④ 사적연금 기준선", "연 1,500만 원", 1]]) +
      kpis([["16.5% / 13.2%", "세액공제율 (총급여 5,500만 원 경계)"], ["이전액 10%", "ISA 이전 추가 공제 (최대 300만 원)"], ["3.3~5.5%", "사적연금 1,500만 원 이하 분리과세"], ["16.5%", "초과 시 분리과세 선택지"]]) +
      src("연말 점검 본문 계산 기준. ISA 이전 추가 공제는 가이드 기준이므로 확정 법령을 확인하세요."); },
    "tax-credit": function () { return "<h2>🧮 한눈에 보기 — 세액공제 한도 구성</h2>" +
      donut([["연금저축", 600, "600만 원", "#38bdf8"], ["IRP 추가분", 300, "300만 원", "#10b981"]], "합산<br>900만 원") +
      "<h3>공제율 (지방소득세 포함)</h3>" + bars([["총급여 5,500만 원 이하", 16.5, "16.5%"], ["총급여 5,500만 원 초과", 13.2, "13.2%"]], 20) +
      kpis([["연 1,800만 원", "납입 자체의 합산 한도"], ["이전액 10%", "ISA 만기 이전 추가 공제 (최대 300만 원·60일 이내)"]]) +
      src("세액공제 계산기 본문 기준. ISA 이전 항목은 가이드 기준이며 확정 법령 확인이 필요합니다. 세액공제는 산출세액을 넘을 수 없습니다."); },
    "financial-income": function () { return "<h2>💰 한눈에 보기 — 금융소득 기준선 2개</h2>" +
      "<h3>연간 기준 금액 (만 원)</h3>" + bars([["건보료 소득 전액 반영", 1000, "1,000만 원", 1], ["종합과세 기준선", 2000, "2,000만 원", 1]]) +
      flow([["2,000만 원 이하", "15.4% 분리과세로 종료"], ["2,000만 원 초과", "비교과세: 큰 쪽 적용", 1], ["관리 수단", "ISA·연금계좌·배당 시점 조절"]]) +
      kpis([["15.4%", "분리과세율 (지방소득세 포함)"], ["200만 원", "ISA 비과세 (서민형 400만 원)"], ["9.9%", "ISA 초과분 분리과세"]]) +
      src("금융소득 관리 본문 계산 기준. 배당가산·외국납부세액공제 등은 반영하지 않았으니 홈택스 모의계산으로 확인하세요."); },
    "bridge": function () { return "<h2>🌉 한눈에 보기 — 소득 공백 구간</h2>" +
      tl([["퇴직", "근로소득 종료", 1], ["55세", "연금계좌(IRP·연금저축) 수령 시작"], ["65세", "국민연금 개시 (기본 가정)"]]) +
      flow([["생활비에서 소득 차감", "재취업·연금계좌·국민연금"], ["부족분은 일반 자산에서", "예금·ISA·주식 등"], ["필요한 일반 자산", "55세 전 부족액의 현재가치 합", 1]]) +
      src("소득 공백 브리지 본문 기준. 모든 금액은 현재가치이며, 세금·건보료 변화는 생활비에 포함해 입력해야 합니다."); },
    "severance": function () { return "<h2>🏦 한눈에 보기 — IRP 이전의 세금 효과</h2>" +
      "<h3>이연퇴직소득세 적용 비율 (연금수령 시)</h3>" + bars([["수령 1~10년차", 70, "70%"], ["수령 11년차부터", 60, "60%"]], 100) +
      "<h3>운용수익 연금소득세율 (나이별)</h3>" + bars([["55~69세", 5.5, "5.5%"], ["70~79세", 4.4, "4.4%"], ["80세 이상", 3.3, "3.3%"]], 6) +
      kpis([["30~40%", "연금 수령 시 퇴직소득세 절감 (본문)"], ["55세 이후", "연금 수령 시작"], ["120%", "연금수령 한도 산식의 비율"]]) +
      src("퇴직금 IRP 이전 본문 계산 기준. 연금소득 1,500만 원 초과 과세·건보료 영향은 반영하지 않았습니다."); },
    "nhis": function () { return "<h2>🩺 한눈에 보기 — 퇴직 후 건강보험 3갈래</h2>" +
      kpis([["임의계속가입", "퇴직 후 36개월·직장 수준"], ["지역가입자", "소득·재산 기준"], ["피부양자", "소득·재산 요건 충족 시"]]) +
      "<h3>지역가입자 소득 반영률</h3>" + bars([["근로·공적연금 소득", 50, "50%"], ["사업·임대 소득", 100, "100%", 1], ["금융소득 (연 1,000만 원 초과 시)", 100, "전액", 1]], 100) +
      kpis([["36개월", "임의계속가입 적용 기간"], ["2개월 이내", "첫 고지서 납부기한에서 신청 기한"], ["7.19%", "건강보험료율 (2026년)"], ["연 2,000만 원 이하", "피부양자 소득 요건"]]) +
      src("퇴직 후 건강보험 본문 기준. 임의계속 본인 부담 비율(50%/100%)은 공단 안내에 명시되지 않아 두 가정을 모두 계산합니다 — 신청 전 공단(1577-1000)에 확인하세요."); },
    "basic-pension": function () { return "<h2>🧓 한눈에 보기 — 기초연금 판정 기준 (2026년)</h2>" +
      "<h3>선정기준액 (월, 만 원)</h3>" + bars([["단독가구", 247, "247만 원"], ["부부가구", 395.2, "395.2만 원"]]) +
      kpis([["월 349,700원", "기준연금액(최대)"], ["116만 원 공제 후 70%", "근로소득 반영 방식"], ["각각 20% 감액", "부부 모두 수급 시"], ["연 4% ÷ 12", "재산 소득환산율 (기본값)"]]) +
      flow([["소득평가액", "근로·연금·기타 소득"], ["+ 재산의 소득환산액", "기본재산액·부채 차감"], ["= 소득인정액", "선정기준액 이하이면 수급", 1]]) +
      src("기초연금 모의판정 본문 기준. 선정기준액 등은 보건복지부 보도·고시 검색으로 확인했고 공식 고시 원문 대조는 못 했으며, 지역별 기본재산액은 2025년 기준입니다. 정확한 판정은 복지로·국민연금공단 모의계산으로 하세요."); },
    "np-extend": function () { return "<h2>🏛️ 한눈에 보기 — 국민연금 추가 납부</h2>" +
      tl([["55세 퇴직 예시", "가입기간이 짧아짐"], ["60세", "임의계속가입 신청 가능"], ["65세 전날까지", "신청 마감 · 보통 최대 5년 납부", 1]]) +
      kpis([["9.5%", "보험료율 (기준소득월액·전액 본인 부담)"], ["40만~659만 원", "기준소득월액 하한~상한"], ["43%", "소득대체율 (2026.1.1 이후 가입기간)"], ["월 3,193,511원", "A값 (2026년)"]]) +
      src("국민연금 추가납부 본문 기준. A값·소득대체율·보험료율은 2차 자료 기준이며 공단 공식 안내와 대조하지 못했습니다. 증가액은 근사식 추정입니다."); },
    "gift": function () { return "<h2>🎁 한눈에 보기 — 증여재산공제 (10년 합산)</h2>" +
      "<h3>받는 사람별 공제액</h3>" + bars([["배우자", 60000, "6억 원"], ["혼인·출산 추가공제 (별도)", 10000, "최대 1억 원"], ["성년 자녀", 5000, "5천만 원"], ["미성년 자녀", 2000, "2천만 원"], ["기타 친족", 1000, "1천만 원"]]) +
      "<h3>증여세율 구간</h3>" + bars([["과세표준 1억 원 이하", 10, "10%"], ["5억 원 이하", 20, "20%"], ["10억 원 이하", 30, "30%"], ["30억 원 이하", 40, "40%"], ["30억 원 초과", 50, "50%", 1]], 50) +
      src("증여세·상속세 본문 기준. 공제·세율은 검색으로 확인한 2차 자료 기준이며 세제개편에 따라 바뀔 수 있습니다. 신고세액공제 3%·상속 공제는 확정 법령 확인이 필요합니다."); },
    "assumptions": function () { return "<h2>📐 한눈에 보기 — 소득세 누진세율</h2>" +
      bars([["1,400만 원 이하", 6, "6%"], ["5,000만 원 이하", 15, "15%"], ["8,800만 원 이하", 24, "24%"], ["1.5억 원 이하", 35, "35%"], ["3억 원 이하", 38, "38%"], ["5억 원 이하", 40, "40%"], ["10억 원 이하", 42, "42%"], ["10억 원 초과", 45, "45%", 1]], 45) +
      kpis([["연 1,500만 원", "사적연금: 16.5% 분리 vs 종합 자동 판정"], ["연 2,000만 원", "금융소득: 15.4% 분리, 초과분 종합"], ["7.19%", "건강보험료율 (2026년 기본)"], ["4.75%", "국민연금 근로자 부담 (2026년)"]]) +
      src("가정·세법 기준 본문 표 기준. 2027년 값은 일부 미확정(발표 전 가정 포함)이며, 재산 점수표는 2차 자료 인용이라 공단 공식 점수표 재확인이 필요합니다."); },
    "rules": function () { return "<h2>🧾 한눈에 보기 — 확인 상태 읽는 법</h2>" +
      kpis([["공식 기준", "법령·고시 기준으로 반영"], ["2차 자료", "인용 자료 기준 · 재확인 필요"], ["학습 자료", "확정 법령 확인 필요"], ["모델 가정", "제도가 아닌 이 도구의 가정"]]) +
      flow([["값·기준 시점 확인", "표의 각 행"], ["근거 기관 확인", "공식 자료로 대조"], ["변동성 확인", "개정이 잦으면 결정 전 재확인", 1]]) +
      src("법령·제도 기준 본문 기준(2026년 12월 시점 정리). 법률·세무 자문이 아닙니다."); },
    "verify": function () { return "<h2>✅ 한눈에 보기 — 교차 검증 방식</h2>" +
      flow([["대표 입력", "사례별 고정값"], ["손계산 기대값", "공식을 직접 풀어 적은 값"], ["이 도구 계산값", "열 때마다 코드 재실행"], ["공식 모의계산 대조", "오른쪽 링크로 직접 확인", 1]]) +
      src("교차 검증 본문 기준. '일치'는 산식 구현의 확인이며 공식 모의계산 결과와 같다는 보증은 아닙니다."); },
    "guide": function () { return "<h2>📖 한눈에 보기 — 사용 흐름 5단계</h2>" +
      flow([["1. 기본 설정", "나이·물가·기준 연도"], ["2. 자산별 변수", "8개 소득원 켜고 끄기"], ["3. 결과 확인", "지표·그래프·상세 표"], ["4. 목표 맞추기", "자동조절·최적 조합"], ["5. 저장·백업", "자동 저장 + JSON", 1]]) +
      kpis([["백만 원", "입력 단위 (원 단위 입력 주의)"], ["2024~2027년", "보험료율 기준 연도 선택"]]) +
      src("사용 가이드 본문 기준. 항목별 설명은 사용자 매뉴얼을 보세요."); },
    "manual": function () { return "<h2>📘 한눈에 보기 — 화면 구성</h2>" +
      flow([["좌측 패널", "시나리오·목표·기본 설정·자산 카드"], ["요약 지표 6개", "한눈에 보는 결과"], ["월간 CIF 그래프", "누적 막대 + 실수령 선"], ["상세 표", "세금·건보료·CSV 저장", 1]]) +
      kpis([["CIF", "매월 들어오는 현금흐름"], ["Net CIF", "세금·건보료·재산세 차감 후"], ["백만 원", "입력 단위 (100 = 1억 원)"], ["90세 이상", "권장 종료 나이"]]) +
      src("사용자 매뉴얼 본문 기준. 결과는 입력 가정에 따른 참고용 추정치입니다."); },
    "links": function () { return "<h2>🔗 한눈에 보기 — 공식 사이트 묶음</h2>" +
      kpis([["내 연금·자산", "통합연금포털·국민연금공단·주택금융공사"], ["세금·보험료", "국세청·홈택스·건강보험공단"], ["법령·통계", "국가법령정보센터·KOSIS·한국은행"], ["상품 비교", "금융소비자 정보포털 파인"]]) +
      src("참고 링크 본문 기준. 외부 사이트 주소·서비스는 각 기관 사정에 따라 바뀔 수 있습니다."); },
    "learn": function () { return "<h2>📚 한눈에 보기 — 가이드 3종</h2>" +
      flow([["통장 TOP3", "ISA·연금저축·IRP 비교"], ["연금 부자 길라잡이", "세금·운용·인출"], ["3개 계좌 활용 전략", "종합→ISA→연금 3단 깔때기", 1]]) +
      kpis([["약 15분", "통장 TOP3 (입문)"], ["약 10분", "3개 계좌 활용 전략 (실행)"]]) +
      src("연금·투자 가이드 목록 본문 기준. 자료는 각 작성 시점 기준이며 각 페이지의 '확인이 필요한 부분'을 함께 읽어 주세요."); },
    "learn-top3": function () { return "<h2>🏦 한눈에 보기 — 통장 TOP3 한도</h2>" +
      "<h3>세액공제 대상 한도 (연, 만 원)</h3>" + bars([["연금저축", 600, "600만 원"], ["연금저축+IRP 합산", 900, "900만 원"]]) +
      kpis([["연 1,800만 원", "연금저축·IRP 납입 한도 (공제는 900만 원분)"], ["55세 이전 인출 시 세금", "연금저축 유동성 제약"], ["중도인출 불가", "IRP (법적 사유 제외)"]]) +
      src("2026 통장 TOP3 본문 기준. ISA 한도(연 4,000만 원·총 2억 원)는 해석 주의가 필요하고 비과세 확대는 세법개정안 단계로, 확정 여부 확인이 필요합니다."); },
    "learn-guide": function () { return "<h2>🧭 한눈에 보기 — 연금 3층 구조</h2>" +
      flow([["1층 국민연금", "국가보장 · 기본"], ["2층 퇴직연금", "기업보장 · DB·DC·IRP"], ["3층 개인연금", "자기보장 · 연금저축·IRP", 1]]) +
      kpis([["연 2,000만 원", "금융소득 종합과세 기준선"], ["합산 900만 원", "연금 세액공제 한도"], ["13.2% / 16.5%", "세액공제율 (총급여 5,500만 원 경계)"]]) +
      src("연금 부자 길라잡이 본문 기준(2025.11.26 자료 재구성). 조기수령 나이·ISA 한도·수익률 수치는 본문 편집자 주의사항을 확인하세요."); },
    "learn-accounts": function () { return "<h2>🔻 한눈에 보기 — 3단 깔때기 자금 흐름</h2>" +
      flow([["① 종합계좌", "자유롭게 굴리기 · 혜택 없음"], ["② ISA", "200만 원 비과세 · 초과 9.9%"], ["③ 연금계좌", "세액공제+과세이연 · 55세 이후 인출", 1]]) +
      donut([["연금저축 공제 대상", 600, "600만 원", "#38bdf8"], ["IRP 추가분", 300, "300만 원", "#10b981"]], "합산<br>900만 원") +
      kpis([["약 118.8만 원/년", "900만 원 납입 시 공제 (13.2% 가정)"], ["이전액 10%", "ISA 만기 전환 추가 공제 (최대 300만 원)"], ["안전자산 30%", "퇴직연금 규제 (본문)"]]) +
      src("3개 계좌 활용 전략 본문 기준(기준일 2026.06.03). 한도·규제는 작성 시점 기준이며 ETF는 예시로 투자 권유가 아닙니다."); }
  };
  function generic() {
    return "<h2>📌 한눈에 보기</h2>" +
      flow([["읽기", "핵심 표·카드 확인"], ["비교", "수치·요건 대조"], ["실행", "계산기·시뮬레이션 연동", 1]]) +
      src("이 페이지 본문의 표·공식 링크 기준.");
  }

  /* 출처 링크는 본문에 실제 표시된 링크를 보존합니다. 단순히 외부 링크가
     있다는 이유로 모든 수치의 공식 출처라고 단정하지 않습니다. */
  function sourcePanel() {
    var main = document.querySelector("main");
    if (!main) return;
    var panel = el('<h2>🔎 본문 근거 · 추가 확인</h2><p class="viz-sub">본문에 연결된 자료입니다. 개별 수치의 기준 연도와 확인 상태는 본문 및 법령·제도 기준에서 확인하세요.</p>');
    var list = document.createElement("ul");
    list.className = "viz-sources";
    var seen = new Set();
    main.querySelectorAll('a[href^="https://"], a[href^="http://"]').forEach(function (a) {
      if (list.children.length >= 16 || seen.has(a.href)) return;
      seen.add(a.href);
      var item = document.createElement("li"), link = document.createElement("a");
      link.href = a.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = a.textContent.trim() || new URL(a.href).hostname;
      var host = document.createElement("small");
      host.textContent = new URL(a.href).hostname;
      item.append(link, host);
      list.appendChild(item);
    });
    var nav = document.createElement("p");
    nav.className = "viz-src";
    [["rules.html", "법령·제도 기준과 확인 상태"], ["assumptions.html", "계산 가정·기준 연도"], ["links.html", "공식 기관 링크"]].forEach(function (entry, i) {
      if (i) nav.appendChild(document.createTextNode(" · "));
      var a = document.createElement("a");
      a.href = entry[0]; a.textContent = entry[1]; nav.appendChild(a);
    });
    if (list.children.length) panel.appendChild(list);
    panel.appendChild(nav);
    main.appendChild(panel);
  }
  /* Phase 2: read the calculation's own rendered cells, not a second model.
     Fixed selectors, exact unit, table order, no storage/network and no input writes. */
  var calculated = {
    bridge: ["brRows", 5, "일반 자산 잔액 추이", "연도별 흐름의 마지막 열 · 현재가치"],
    "financial-income": ["fiRows", 1, "금융소득 규모별 추정 세금", "현재 조건을 사용한 비교표의 추정 세금 열"],
    severance: ["svCompare", 1, "연금 수령 기간별 세금 합계", "동일 조건·수령 기간별 비교표"],
    "np-extend": ["neRows", 2, "납부액을 뺀 순이득", "누적 연금 증가분에서 납부액을 뺀 표의 순이득 열"],
    "tax-credit": ["tcCum", 1, "누적 환급액 (가정)", "납입·소득 변동 없다고 가정한 본문 표"],
    nhis: ["nhYears", null, "36개월 보험료 합계 비교", "연차별 보험료 합계 표의 합계 행 · 부담 비율별 두 가정 병기"]
  };
  function resultChart() {
    var spec = calculated[page];
    if (!spec) return;
    var body = document.getElementById(spec[0]);
    if (!body || !body.closest) return;
    var table = body.closest("table"), wrapper = table.parentNode;
    var fig = document.createElement("figure"); fig.className = "viz-result";
    var heading = document.createElement("figcaption"); heading.textContent = spec[2] + " (만원)"; fig.appendChild(heading);
    var summary = document.createElement("p"); summary.className = "viz-sub"; fig.appendChild(summary);
    var chart = document.createElement("div"); chart.className = "viz-result-plot"; fig.appendChild(chart);
    var source = document.createElement("p"); source.className = "viz-src";
    source.textContent = "근거 · " + spec[3] + " · 현재 입력과 함께 갱신되며 표의 표시값을 그대로 사용합니다. 모의계산이며 공식 판정이 아닙니다.";
    fig.appendChild(source); wrapper.parentNode.insertBefore(fig, wrapper);
    function make(tag, cls, value) { var e = document.createElement(tag); if (cls) e.className = cls; if (value !== undefined) e.textContent = value; return e; }
    function readRows() {
      var rows = Array.from(body.querySelectorAll("tr"));
      if (page === "nhis") {
        var total = rows.find(function (r) { return r.cells[0] && r.cells[0].textContent.trim() === "합계"; });
        return total ? ["지역가입자", "임의계속 50% 가정", "임의계속 100% 가정"].map(function (label, i) { return [label, moneyCell(total.cells[i + 1].textContent)]; }) : [];
      }
      return rows.map(function (r) { return [r.cells[0] ? r.cells[0].textContent.trim() : "", r.cells[spec[1]] ? moneyCell(r.cells[spec[1]].textContent) : null]; });
    }
    function render() {
      chart.textContent = "";
      var rows = readRows();
      // Refuse missing data rather than silently drawing a partial or misleading series.
      if (!rows.length || rows.some(function (r) { return r[1] === null || !r[0]; })) { summary.textContent = "표에 비교 가능한 결과가 나타나면 그래프가 표시됩니다."; return; }
      var values = rows.map(function (r) { return r[1]; }), range = extent(values), lo = range[0], hi = range[1];
      var fmt = function (v) { return v.toLocaleString("ko-KR", {maximumFractionDigits: 3}); };
      var low = rows[values.indexOf(Math.min.apply(null, values))], high = rows[values.indexOf(Math.max.apply(null, values))];
      summary.textContent = "표시 범위: " + low[0] + " " + fmt(low[1]) + " ~ " + high[0] + " " + fmt(high[1]) + "만원 · " + rows.length + "개 항목";
      if (rows.length > 15) {
        // A compact SVG trace (table row order, not invented interpolated dates).
        var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 500 126"); svg.setAttribute("class", "viz-trace"); svg.setAttribute("aria-hidden", "true");
        function line(tag, attrs) { var e = document.createElementNS(ns, tag); Object.keys(attrs).forEach(function(k){e.setAttribute(k,String(attrs[k]));}); svg.appendChild(e); return e; }
        function y(v) { return 12 + (hi - v) / (hi - lo) * 98; }
        line("line", {x1:8,x2:492,y1:y(0),y2:y(0),class:"viz-zero"});
        var points = rows.map(function(r, i){return (8 + 484*i/(rows.length-1)).toFixed(2) + "," + y(r[1]).toFixed(2);}).join(" ");
        line("polyline", {points:points,class:"viz-series"});
        chart.appendChild(svg);
        var endpoints = make("div", "viz-endpoints"); endpoints.appendChild(make("span", "", rows[0][0] + " · " + fmt(rows[0][1]))); endpoints.appendChild(make("span", "", rows[rows.length - 1][0] + " · " + fmt(rows[rows.length - 1][1]))); chart.appendChild(endpoints);
      } else {
        var zero = 100 * -lo / (hi-lo);
        rows.forEach(function (r) {
          var row = make("div", "viz-actual-row"); row.appendChild(make("span", "", r[0]));
          var track = make("div", "viz-actual-track"), base = make("i", "viz-baseline"), fill = make("i", "viz-actual-fill" + (r[1]<0 ? " negative" : ""));
          track.setAttribute("aria-hidden","true"); base.style.left = zero + "%";
          fill.style.left = 100*(Math.min(0,r[1])-lo)/(hi-lo) + "%"; fill.style.width = 100*Math.abs(r[1])/(hi-lo) + "%";
          track.append(base,fill); row.appendChild(track); row.appendChild(make("strong", "", fmt(r[1]))); chart.appendChild(row);
        });
      }
    }
    render();
    if (typeof MutationObserver !== "undefined") new MutationObserver(render).observe(body, {childList:true, subtree:true, characterData:true});
  }

  // Long guides gain a compact topic index; headings are not reordered or duplicated.
  function guideIndex(main, dash) {
    if (["assumptions","guide","manual","learn-guide","learn-accounts","learn-top3","links"].indexOf(page)<0) return;
    var heads = Array.from(main.querySelectorAll("h2")).filter(function(h){return !h.closest(".viz");});
    if(heads.length<4) return;
    var nav = document.createElement("nav"); nav.className="viz-topics"; nav.setAttribute("aria-label","본문 바로가기");
    var label = document.createElement("h2"); label.textContent="필요한 항목부터 읽기"; nav.appendChild(label);
    var list = document.createElement("ol");
    heads.forEach(function(h, i){
      if (!h.id) { var id="viz-topic-"+(i+1); while(document.getElementById(id)) id+="x"; h.id=id; }
      var li=document.createElement("li"), a=document.createElement("a"); a.href="#"+h.id; a.textContent=h.textContent.trim(); li.appendChild(a); list.appendChild(li);
    }); nav.appendChild(list); main.insertBefore(nav,dash.nextSibling);
  }

  function init() {
    var main = document.querySelector("main");
    if (!main || main.querySelector(".viz")) return;
    var dash = el((D[page] || generic)());
    /* 앱형 화면(시뮬레이션·마법사·비교)은 작업 흐름을 막지 않도록 본문 끝에 둡니다. */
    if (page === "simulation" || page === "wizard" || page === "compare") main.appendChild(dash);
    else {
      var h1 = main.querySelector("h1");
      if (h1 && h1.parentNode === main) main.insertBefore(dash, h1.nextSibling);
      else if (h1) { /* 홈처럼 h1이 히어로 안에 있으면 그 블록 뒤에 둡니다 */
        var block = h1;
        while (block.parentNode && block.parentNode !== main) block = block.parentNode;
        main.insertBefore(dash, block.nextSibling);
      } else main.insertBefore(dash, main.firstChild);
    }
    guideIndex(main, dash);
    resultChart();
    sourcePanel();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
