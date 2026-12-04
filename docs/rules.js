/* 법령·제도 기준 표: 계산에 쓰는 규칙마다 값, 기준 시점, 근거, 확인 상태, 바뀔 가능성을 한곳에 모았습니다.
 * status: official(공식 고시·법령 기준으로 코드에 반영) / secondary(공식 점수표·보도 등을 인용한 2차 자료 기준, 공단·국세청 재확인 필요) /
 *         guide(학습 자료 기준, 확정 법령 확인 필요) / assumption(제도가 아니라 모델 가정, 사용자가 바꿀 수 있음)
 * volatility: high(개정·고시가 잦음) / mid(수년에 한 번) / low(거의 안 바뀜). where: 이 값이 쓰이는 화면. */
(function (global) {
  "use strict";

  var SRC = {
    law: { name: "국가법령정보센터", url: "https://www.law.go.kr" },
    nts: { name: "국세청", url: "https://www.nts.go.kr" },
    nhis: { name: "국민건강보험공단", url: "https://www.nhis.or.kr" },
    nps: { name: "국민연금공단", url: "https://www.nps.or.kr" },
    hf: { name: "한국주택금융공사", url: "https://www.hf.go.kr" },
    fss: { name: "금융감독원 통합연금포털", url: "https://100lifeplan.fss.or.kr" },
    model: { name: "이 도구의 모델 가정", url: "assumptions.html" },
  };

  var RULES = [
    // ---- 소득세 ----
    { id: "tax-brackets", cat: "소득세", name: "소득세 기본세율", value: "6%(1,400만원) · 15% · 24% · 35%(1.5억) · 38% · 40% · 42% · 45%(10억 초과)", year: "2023~", src: "nts", status: "official", vol: "mid", where: ["시뮬레이션", "퇴직금 IRP 이전", "금융소득"], note: "지방소득세 10%를 별도 가산합니다." },
    { id: "pension-deduction", cat: "소득세", name: "연금소득공제", value: "350만원 이하 전액, 350~700만원 40%, 700~1,400만원 20%, 1,400만원 초과 10%, 한도 900만원", year: "현행", src: "nts", status: "official", vol: "mid", where: ["시뮬레이션"], note: "" },
    { id: "earned-deduction", cat: "소득세", name: "근로소득공제·세액공제", value: "공제 한도 2,000만원, 세액공제 산출세액 130만원 이하 55%·초과 30%(한도 74만→66만→50만→20만원)", year: "현행", src: "nts", status: "official", vol: "mid", where: ["시뮬레이션"], note: "재취업 근로소득 계산에 사용합니다." },
    { id: "pension-tax-age", cat: "연금소득세", name: "연금소득 원천징수 세율(지방소득세 포함)", value: "55~69세 5.5%, 70~79세 4.4%, 80세 이상 3.3%", year: "현행", src: "nts", status: "official", vol: "mid", where: ["시뮬레이션", "퇴직금 IRP 이전"], note: "" },
    { id: "pension-15m", cat: "연금소득세", name: "사적연금 분리과세 한도", value: "연 1,500만원 이하 저율 분리과세, 초과 시 16.5% 분리과세와 종합과세 중 선택", year: "현행", src: "nts", status: "official", vol: "high", where: ["시뮬레이션"], note: "한도 금액이 개정 논의 대상이 된 적이 있어 변경 가능성이 큽니다." },
    { id: "pension-penalty", cat: "연금소득세", name: "연금외수령(중도인출) 세율", value: "운용수익·세액공제 받은 원금 기타소득세 16.5%", year: "현행", src: "nts", status: "official", vol: "mid", where: ["시뮬레이션", "퇴직금 IRP 이전"], note: "55세 전 인출은 연금수령 요건에 해당하지 않습니다." },
    { id: "pension-min-age", cat: "연금소득세", name: "연금계좌 연금수령 가능 나이", value: "55세 이후", year: "현행", src: "law", status: "official", vol: "mid", where: ["시뮬레이션", "소득 공백 브리지"], note: "" },
    // ---- 금융소득 ----
    { id: "fin-2000", cat: "금융소득", name: "금융소득 종합과세 기준", value: "연 2,000만원 초과 시 종합과세(비교과세), 이하는 14%(지방세 포함 15.4%) 분리과세", year: "현행", src: "nts", status: "official", vol: "high", where: ["금융소득", "시뮬레이션"], note: "배당가산(Gross-up)·배당세액공제는 반영하지 않았습니다." },
    // ---- 퇴직소득 ----
    { id: "sev-tenure", cat: "퇴직소득", name: "근속연수공제", value: "5년 이하 100만원×년, 5~10년 500만+200만×(년−5), 10~20년 1,500만+250만×(년−10), 20년 초과 4,000만+300만×(년−20)", year: "2020년 이후 퇴직", src: "law", status: "official", vol: "mid", where: ["퇴직금 IRP 이전"], note: "" },
    { id: "sev-converted", cat: "퇴직소득", name: "환산급여공제", value: "800만원 이하 100%, ~7,000만원 60%, ~1억원 55%, ~3억원 45%, 3억원 초과 35%", year: "현행", src: "law", status: "official", vol: "mid", where: ["퇴직금 IRP 이전"], note: "" },
    { id: "sev-pension-cut", cat: "퇴직소득", name: "연금수령 시 퇴직소득세 감면", value: "연금수령 1~10년차 70%, 11년차부터 60% 부과", year: "현행", src: "law", status: "official", vol: "mid", where: ["퇴직금 IRP 이전", "시뮬레이션"], note: "" },
    { id: "sev-limit", cat: "퇴직소득", name: "연금수령 한도", value: "연금계좌 평가액 ÷ (11 − 연금수령연차) × 120%", year: "현행", src: "law", status: "official", vol: "mid", where: ["퇴직금 IRP 이전"], note: "한도를 넘으면 연금외수령으로 감면이 적용되지 않습니다." },
    { id: "sev-irp-move", cat: "퇴직소득", name: "55세 이전 퇴직급여의 IRP 이전", value: "원칙적으로 IRP로 지급(예외 있음)", year: "현행", src: "law", status: "guide", vol: "mid", where: ["퇴직금 IRP 이전"], note: "예외 요건은 확정 법령 확인 필요." },
    // ---- 세액공제 ----
    { id: "credit-caps", cat: "세액공제", name: "연금계좌 세액공제 한도", value: "연금저축 600만원, 연금저축+IRP 합산 900만원, 연 납입한도 1,800만원", year: "현행", src: "nts", status: "official", vol: "high", where: ["세액공제 계산기"], note: "" },
    { id: "credit-rate", cat: "세액공제", name: "세액공제율", value: "16.5%(총급여 5,500만원 이하 또는 종합소득금액 4,500만원 이하), 초과 13.2% (지방소득세 포함)", year: "현행", src: "nts", status: "official", vol: "high", where: ["세액공제 계산기"], note: "고소득자 한도 축소는 반영하지 않았습니다." },
    { id: "isa-benefit", cat: "ISA", name: "ISA 비과세·분리과세", value: "만기 이익 일반형 200만원(서민형 400만원) 비과세, 초과분 9.9% 분리과세, 의무가입 3년, 연 2,000만원·총 1억원 납입", year: "현행", src: "nts", status: "official", vol: "high", where: ["시뮬레이션", "금융소득"], note: "개정 논의가 잦은 항목입니다." },
    { id: "isa-transfer", cat: "ISA", name: "ISA 만기자금 연금계좌 이전 추가 공제", value: "이전액의 10%, 최대 300만원 추가 세액공제", year: "현행", src: "nts", status: "guide", vol: "high", where: ["세액공제 계산기", "시뮬레이션"], note: "학습 자료 기준이며 확정 법령 확인이 필요합니다." },
    // ---- 건강보험 ----
    { id: "nhis-rate", cat: "건강보험", name: "건강보험료율", value: "7.19% (2026년), 직장가입자는 노사 각 절반", year: "2026", src: "nhis", status: "official", vol: "high", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "매년 말 결정됩니다. 연도별 값은 아래 표를 참고하세요." },
    { id: "nhis-ltci", cat: "건강보험", name: "장기요양보험료율", value: "건강보험료의 13.14% (2026년) → 13.90% (2027년, 소득 대비 0.9994%)", year: "2026~2027", src: "nhis", status: "official", vol: "high", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "2027년 값은 2026.10.30 장기요양위원회 의결(보건복지부 발표) 기준입니다." },
    { id: "nhis-point", cat: "건강보험", name: "재산 점수당 금액", value: "211.5원 (2026년)", year: "2026", src: "nhis", status: "official", vol: "high", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "" },
    { id: "nhis-income", cat: "건강보험", name: "지역가입자 소득 반영", value: "근로·연금 50%, 사업·임대 100%, 금융소득 연 1,000만원 초과 시 전액, 사적연금은 옵션(기본 제외)", year: "현행", src: "nhis", status: "secondary", vol: "high", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "시뮬레이션은 국민연금 50%·금융소득 1,000만원 기준으로 단순화했습니다." },
    { id: "nhis-property", cat: "건강보험", name: "재산 보험료 부과점수표", value: "공시가격×60%(또는 전월세 보증금×30%) − 1억원 공제 후 60등급 점수표", year: "2024.5 개정", src: "nhis", status: "secondary", vol: "mid", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "점수표는 2차 자료 2곳의 일치 값으로, 공단 공식 점수표로 재확인이 필요합니다." },
    { id: "nhis-min", cat: "건강보험", name: "월 최저 보험료(하한)", value: "20,160원 (2026년, 직장·지역 공통) · 2024~2025년 19,780원", year: "2026", src: "nhis", status: "official", vol: "high", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "공단 「월별 건강보험료액의 상한과 하한에 관한 고시」(2025.12.24 개정) 기준. 시뮬레이션은 보험료율 기준 연도의 값을 씁니다. 2027년 값은 발표 전이라 2026년 값을 가정했습니다." },
    { id: "nhis-cap", cat: "건강보험", name: "직장 보수월액보험료 상한", value: "월 9,183,480원 (2026년) · 2025년 9,008,340원 · 2024년 8,481,420원", year: "2026", src: "nhis", status: "official", vol: "high", where: ["시뮬레이션", "퇴직 후 건강보험"], note: "「월별 건강보험료액의 상한과 하한에 관한 고시」(2025.12.24 개정) 기준. 시뮬레이션은 보험료율 기준 연도의 값을 씁니다. 2027년 값은 고시 전이라 2026년 값을 가정했습니다." },
    { id: "nhis-continue", cat: "건강보험", name: "임의계속가입", value: "퇴직 후 36개월, 퇴직 전 18개월 중 직장가입 통산 1년 이상, 첫 지역보험료 납부기한에서 2개월 이내 신청, 보험료는 퇴직 전 12개월 평균 보수월액 기준", year: "공단 안내(2022.12)", src: "nhis", status: "secondary", vol: "mid", where: ["퇴직 후 건강보험"], note: "본인 부담 비율(50%/100%)은 공단 안내에서 확인하지 못해 두 가정을 모두 계산합니다." },
    { id: "nhis-dependent", cat: "건강보험", name: "피부양자 소득·재산 요건", value: "소득 연 2,000만원 이하, 사업소득 없음, 재산 과세표준 5.4억원 이하(5.4억~9억원은 소득 1,000만원 이하)", year: "2022.9~", src: "nhis", status: "secondary", vol: "mid", where: ["퇴직 후 건강보험"], note: "친족·부양 요건은 확인하지 않습니다." },
    { id: "ub-amount", cat: "실업급여", name: "구직급여 지급액", value: "퇴직 전 3개월 평균임금 일액의 60%. 1일 상·하한은 이직 연도 기준: 2026년 68,100원·66,048원, 2024~2025년 66,000원·63,104원/64,192원, 2027년 하한 68,480원(상한 미확정)", year: "2024~2027", src: "law", status: "secondary", vol: "high", where: ["시뮬레이션"], note: "하한은 그해 최저임금×8시간×80%입니다(2027년 최저임금 10,700원 고시). 2027년 상한은 시행령 개정 전이라, 현행 상한이 하한보다 낮은 점을 반영해 모두 하한을 받는 것으로 가정했습니다. 정부 개편안(상한=하한×103%, 주 6일 지급)은 법 개정 후 반영합니다." },
    { id: "ub-days", cat: "실업급여", name: "소정급여일수", value: "50세 이상·장애인: 피보험기간 1년 미만 120일, 1~3년 180일, 3~5년 210일, 5~10년 240일, 10년 이상 270일 (50세 미만은 120·150·180·210·240일)", year: "현행", src: "law", status: "guide", vol: "mid", where: ["시뮬레이션"], note: "고용보험법 별표 기준으로 반영했으나 이번에 검색으로 대조하지 못했습니다. 확정 법령 확인 필요." },
    { id: "ub-condition", cat: "실업급여", name: "수급 자격·조기재취업수당", value: "비자발적 이직(정년퇴직 포함), 이직 전 18개월 중 피보험단위기간 180일 이상, 적극적 구직활동. 소정급여일수의 절반 이상을 남기고 재취업하면 남은 급여의 50%를 조기재취업수당으로 지급", year: "현행", src: "law", status: "guide", vol: "mid", where: ["시뮬레이션"], note: "조기재취업수당의 세부 요건(재취업 후 12개월 이상 고용 유지 등)과 정년퇴직의 수급자격 인정 여부는 확인하지 못했습니다. 확정 법령·고용24 확인 필요." },
    { id: "gift-deduct", cat: "증여·상속", name: "증여재산공제·혼인출산 추가공제", value: "10년 합산·증여자별: 배우자 6억원, 직계존속→성년 자녀 5천만원, 미성년 자녀 2천만원, 기타 친족 1천만원. 혼인(신고일 전후 2년)·출산(2년) 증여 최대 1억원 추가(2024.1.1 이후)", year: "2026", src: "nts", status: "secondary", vol: "high", where: ["증여세·상속세 계산기"], note: "검색으로 확인한 2차 자료 기준입니다. 세제개편으로 바뀔 수 있으나 개편안 내용이 자료마다 달라 확정하지 못했습니다." },
    { id: "gift-rate", cat: "증여·상속", name: "증여세·상속세 세율", value: "과세표준 1억원 이하 10%, 5억원 이하 20%(누진공제 1천만원), 10억원 이하 30%(6천만원), 30억원 이하 40%(1.6억원), 초과 50%(4.6억원)", year: "현행", src: "nts", status: "secondary", vol: "high", where: ["증여세·상속세 계산기"], note: "세제개편으로 구간·세율이 바뀔 가능성이 있습니다." },
    { id: "estate-deduct", cat: "증여·상속", name: "상속공제·신고세액공제", value: "일괄공제 5억원 + 배우자 상속공제 최소 5억원, 신고세액공제 3%", year: "현행", src: "law", status: "guide", vol: "high", where: ["증여세·상속세 계산기"], note: "상속세 공제와 신고세액공제율은 검색으로 확인하지 못했습니다. 확정 법령 확인 필요." },
    // ---- 국민연금 ----
    { id: "np-rate", cat: "국민연금", name: "국민연금 보험료율", value: "9.5% (근로자 4.75%, 2026년), 2027년 10% 예정", year: "2026~2027", src: "nps", status: "official", vol: "high", where: ["시뮬레이션"], note: "기준소득월액 상한은 2026.7 기준 659만원입니다." },
    { id: "np-extend", cat: "국민연금", name: "임의계속가입(60세 이후 보험료 납부)", value: "가입 이력이 있는 사람이 60세 이후 65세 전날까지 신청, 보험료 9.5%(기준소득월액 하한 40만원~상한 659만원) 전액 본인 부담, 반환일시금 수령자·노령연금 수급자는 불가", year: "2026", src: "nps", status: "secondary", vol: "high", where: ["국민연금 추가 납부 계산기"], note: "검색으로 확인한 2차 자료 기준입니다. 보험료율은 2026년 9.5%에서 매년 인상됩니다." },
    { id: "np-a-value", cat: "국민연금", name: "A값·소득대체율", value: "A값 월 3,193,511원(2026), 소득대체율 43%(2026.1.1 이후 가입기간)", year: "2026", src: "nps", status: "secondary", vol: "high", where: ["국민연금 추가 납부 계산기"], note: "기본연금액의 정확한 산식은 확인하지 못해 '(소득대체율÷40)×(A값+기준소득월액)÷2'로 1년 추가 가입의 연금 증가분을 근사했습니다. 확정 산식 확인 필요." },
    { id: "np-timing", cat: "국민연금", name: "조기·연기 수령 증감률", value: "조기 −6%/년(최대 −30%), 연기 +7.2%/년(최대 +36%)", year: "현행", src: "nps", status: "official", vol: "mid", where: ["시뮬레이션", "가이드 사례"], note: "수급 개시 나이는 출생연도별로 다릅니다(최대 65세)." },
    { id: "np-earned-cut", cat: "국민연금", name: "조기노령연금 수급 중 소득 있는 업무 종사 시 감액·정지", value: "소득이 월 일정 금액(A값 등, 매년 고시)을 넘으면 연금 일부 감액 또는 정지(최대 5년)", year: "현행", src: "nps", status: "guide", vol: "high", where: ["시뮬레이션(경고만)"], note: "2026년에 소득 기준이 개정되었다는 보도(월 약 519만원 등)와 조기노령연금 신청 요건(월평균 소득 A값 3,193,511원 이하) 설명이 서로 달라 정확한 기준을 확인하지 못했습니다. 시뮬레이션은 기본적으로 경고만 하고, 옵션을 켜면 근로소득이 입력한 기준(기본 A값)을 넘는 달에 국민연금을 0으로 보는 보수적 단순화를 적용합니다. 확정 법령·공단 확인 필요." },
    { id: "bp-limit", cat: "기초연금", name: "기초연금 선정기준액·기준연금액", value: "선정기준액 단독 월 247만원·부부 월 395.2만원, 기준연금액(최대) 월 349,700원 (2026년)", year: "2026", src: "nps", status: "secondary", vol: "high", where: ["기초연금 모의판정"], note: "보건복지부 보도와 고시를 검색해 확인한 2차 자료 기준이며 매년 조정됩니다." },
    { id: "bp-income", cat: "기초연금", name: "기초연금 소득인정액 산정", value: "근로소득 116만원 공제 후 30% 추가 공제, 재산은 기본재산액·금융재산 공제(2,000만원)·부채를 뺀 뒤 연 4% 환산", year: "현행", src: "nps", status: "guide", vol: "high", where: ["기초연금 모의판정"], note: "지역별 기본재산액(기본 값은 2025년)·금융재산 공제·환산율은 확정 값을 확인하지 못해 입력값으로 둡니다. 확정 고시 확인 필요." },
    { id: "bp-cut", cat: "기초연금", name: "부부감액·국민연금 연계감액", value: "부부 동시 수급 시 각각 20% 감액, 국민연금 월 수급액이 기준연금액 150%(약 52.5만원) 초과 시 연계감액 가능(최소 기준연금액의 50%)", year: "현행", src: "nps", status: "guide", vol: "high", where: ["기초연금 모의판정"], note: "연계감액의 정확한 계산식은 반영하지 않고 범위만 보여줍니다(확정 법령 확인 필요)." },
    // ---- 주택 ----
    { id: "hf-rm", cat: "주택", name: "주택연금(일반주택, 종신지급 정액형)", value: "가입 55세 이상, 지급액은 연령·주택가격별 지급률표(시뮬레이션은 근사 표), 주택가격 상한 12억원", year: "현행", src: "hf", status: "secondary", vol: "high", where: ["시뮬레이션"], note: "실제 지급액은 한국주택금융공사 모의계산으로 확인하세요." },
    { id: "prop-tax", cat: "주택", name: "재산세", value: "1세대 1주택 특례세율, 지방교육세 20%·도시지역분 0.14% 포함", year: "현행", src: "law", status: "official", vol: "high", where: ["시뮬레이션"], note: "" },
    // ---- 모델 가정 ----
    { id: "m-return", cat: "모델 가정", name: "수익률·물가", value: "자산별 기대 수익률, 물가 2.2%, 모두 사용자가 조정", year: "사용자 입력", src: "model", status: "assumption", vol: "high", where: ["시뮬레이션", "소득 공백 브리지"], note: "미래 수익률은 보장되지 않습니다." },
    { id: "m-bridge", cat: "모델 가정", name: "소득 공백 브리지 단순화", value: "세금·건강보험료는 생활비에 포함해 입력, 연금계좌는 55세부터 수령", year: "모델", src: "model", status: "assumption", vol: "low", where: ["소득 공백 브리지"], note: "" },
    { id: "m-spouse", cat: "모델 가정", name: "부부 합산 모드 단순화", value: "배우자 소득(국민연금·근로)만 입력, 배우자 세금은 본인 기준으로 따로 계산, 직장 근무 시 본인이 피부양자(소득 2,000만원·재산 5.4억원 이하)가 되면 건강보험료 0원", year: "모델", src: "model", status: "assumption", vol: "low", where: ["시뮬레이션"], note: "배우자 자산·개인연금·금융소득, 친족 요건, 세대 합산 건강보험의 세부 규정은 반영하지 않습니다." },
    { id: "m-spending", cat: "모델 가정", name: "생활비 곡선·의료비", value: "활동기 100%, 중간기 85%, 후기 80%, 의료·돌봄비는 물가보다 높게 상승", year: "모델", src: "model", status: "assumption", vol: "low", where: ["시뮬레이션"], note: "" },
  ];

  var STATUS = {
    official: { label: "공식 기준", cls: "ok" },
    secondary: { label: "2차 자료·재확인 필요", cls: "warn" },
    guide: { label: "학습 자료 기준·확정 법령 확인 필요", cls: "warn" },
    assumption: { label: "모델 가정", cls: "info" },
  };
  var VOL = { high: "높음", mid: "보통", low: "낮음" };

  global.SimulatorRules = { rules: RULES, sources: SRC, status: STATUS, volatility: VOL };

  // ---------------- 화면 ----------------
  if (typeof document === "undefined") return;
  var root = document.getElementById("rulesBody");
  if (!root) return;
  var qEl = document.getElementById("rulesSearch"), catEl = document.getElementById("rulesCats"), flagEl = document.getElementById("rulesFlags");
  var state = { cat: "all", flag: "all" };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var cats = []; RULES.forEach(function (r) { if (cats.indexOf(r.cat) < 0) cats.push(r.cat); });

  function chips(box, items, key) {
    box.textContent = "";
    items.forEach(function (it) {
      var b = el("button", "chip" + (state[key] === it.id ? " active" : ""), it.label);
      b.type = "button"; b.setAttribute("aria-pressed", String(state[key] === it.id));
      b.addEventListener("click", function () { state[key] = it.id; render(); });
      box.appendChild(b);
    });
  }
  function match(r, q) {
    if (!q) return true;
    var hay = [r.cat, r.name, r.value, r.year, r.note, SRC[r.src].name, r.where.join(" ")].join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }
  function render() {
    chips(catEl, [{ id: "all", label: "전체 " + RULES.length }].concat(cats.map(function (c) { return { id: c, label: c + " " + RULES.filter(function (r) { return r.cat === c; }).length }; })), "cat");
    chips(flagEl, [{ id: "all", label: "모두" }, { id: "recheck", label: "재확인 필요" }, { id: "high", label: "바뀔 가능성 높음" }, { id: "assumption", label: "모델 가정" }], "flag");
    var q = qEl.value.trim();
    root.textContent = "";
    var n = 0;
    RULES.forEach(function (r) {
      if (state.cat !== "all" && state.cat !== r.cat) return;
      if (state.flag === "recheck" && (r.status === "official" || r.status === "assumption")) return;
      if (state.flag === "high" && r.vol !== "high") return;
      if (state.flag === "assumption" && r.status !== "assumption") return;
      if (!match(r, q)) return;
      n++;
      var tr = el("tr");
      var tdName = el("td"); tdName.appendChild(el("strong", null, r.name)); tdName.appendChild(el("div", "hint", r.cat));
      tr.appendChild(tdName);
      var tdVal = el("td", null, r.value);
      if (r.note) tdVal.appendChild(el("div", "hint", r.note));
      tr.appendChild(tdVal);
      tr.appendChild(el("td", null, r.year));
      var tdSrc = el("td");
      if (/^https?:/.test(SRC[r.src].url)) { var a = el("a", null, SRC[r.src].name); a.href = SRC[r.src].url; a.target = "_blank"; a.rel = "noopener"; tdSrc.appendChild(a); }
      else { var a2 = el("a", null, SRC[r.src].name); a2.href = SRC[r.src].url; tdSrc.appendChild(a2); }
      tr.appendChild(tdSrc);
      var tdSt = el("td"); tdSt.appendChild(el("span", "rl-badge rl-" + STATUS[r.status].cls, STATUS[r.status].label)); tr.appendChild(tdSt);
      var tdVol = el("td", "rl-vol rl-vol-" + r.vol, VOL[r.vol]); tr.appendChild(tdVol);
      tr.appendChild(el("td", null, r.where.join(" · ")));
      root.appendChild(tr);
    });
    document.getElementById("rulesCount").textContent = n + "개 항목";
  }
  qEl.addEventListener("input", render);
  render();
})(typeof window !== "undefined" ? window : globalThis);
