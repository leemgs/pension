# pension docs

> 이 폴더는 **노후 현금흐름(CIF) 시뮬레이션 웹앱 본체**입니다(GitHub Pages). 연금·세금·건보료를 반영한 월 실수령액 시뮬레이션과 계산기·가이드 페이지 27개가 모두 빌드 없이 브라우저에서 동작합니다.

> [!IMPORTANT]
> 결과는 입력 가정에 따른 참고용 추정치이며 세무·재무 자문이 아닙니다. 세법·보험료율 기준은 2024~2027년 값(2027년은 일부 미확정)입니다(루트 README 면책 고지).

## 한눈에 보기

| 항목 | 값 | 근거 |
|---|---|---|
| HTML 페이지 | **27개** (리다이렉트 `simulator.html` 포함) | `docs/*.html` |
| 페이지 묶음 | 5개 — 시작·시뮬레이션 4 · 시나리오 2 · 계산기 10 · 기준·검증 5 · 가이드 6 | 아래 페이지 맵 |
| JS 모듈 | 계산 엔진 `engine.js` + 기준값 `taxrates.js` + 페이지별 모듈 + 공통 `nav.js`·`assets/site.js`·`assets/viz.js` | 각 페이지 `<script src>` |
| 기준값 연도 | 2024~2027 (기본 적용 `LATEST = 2026`, 2027은 `partial`) | `taxrates.js` |
| 마지막 공식 대조일 | 2026-12-04 | `taxrates.js` `CHECKED` |
| 가이드 사례 | 32종 | 루트 README `cases.js` 설명 |
| 테스트 | `tests/*.test.js` 41개, Node 22로 실행 | `tests/`, `.github/workflows/test.yml` |
| 접근 | 접속 코드 게이트 — 코드가 아니라 **SHA-256 해시만** 저장 | `config/access.json`, `assets/site.js` |

```mermaid
pie showData
    title "페이지 묶음별 개수 (27)"
    "계산기" : 10
    "가이드·매뉴얼" : 6
    "기준·검증" : 5
    "시작·시뮬레이션" : 4
    "시나리오·비교" : 2
```

### 기준값 흐름 (공개 제도 값, `taxrates.js`)

```mermaid
xychart-beta
    title "건강보험료율 vs 국민연금 근로자 부담률 (%)"
    x-axis [ "2024", "2025", "2026", "2027 (일부 미확정)" ]
    y-axis "%" 0 --> 8
    bar [7.09, 7.09, 7.19, 7.19]
    line [4.5, 4.5, 4.75, 5.0]
```

> [!NOTE]
> 막대 = `nhisRate`, 선 = `npEmployeeRate` (`taxrates.js` `YEARS`). 2027 행은 `partial: true`로 표시돼 있습니다. 같은 흐름을 사이트의 `overview.html`(한눈에 보기)이 SVG 그래프로 보여 줍니다.

## 페이지 맵

| 묶음 | 페이지 파일 | 무엇을 보여 주나 (`<h1>`) | 주요 JS |
|---|---|---|---|
| 시작 | `index.html` | 홈 — 모든 메뉴를 카드로 고르는 첫 화면 | `taxrates.js` |
| 시작 | `wizard.html` | 🚀 시작 마법사 (질문 → 초기값) | `engine.js`, `analysis.js`, `wizard.js` |
| 시뮬레이션 | `simulation.html` | 나의 노후 현금흐름(CIF) 시뮬레이션 | `engine.js`, `share.js`, `debt.js`, `basic.js`, `cases.js`, `analysis.js`, `help.js`, `app.js` |
| 시뮬레이션 | `simulator.html` | 예전 주소 → `simulation.html` 리다이렉트 | — |
| 시나리오 | `scenarios.html` | 🗂️ 시나리오 (`?preset=1~3` 딥링크) | `cases.js`, `scenarios.js` |
| 시나리오 | `compare.html` | ⚖️ 시나리오 비교 | `engine.js`, `cases.js`, `analysis.js`, `compare.js` |
| 계산기 | `tax-credit.html` | 🧮 연말정산 세액공제 계산기 | `taxcredit.js` |
| 계산기 | `financial-income.html` | 💰 금융소득 2,000만원 관리 | `engine.js`, `fincome.js` |
| 계산기 | `basic-pension.html` | 🧓 기초연금 모의판정 | `basic.js` |
| 계산기 | `np-extend.html` | 🏛️ 국민연금 추가 납부 효과 계산 | `npextend.js` |
| 계산기 | `gift.html` | 🎁 증여세·상속세 간이 계산 | `gift.js` |
| 계산기 | `severance.html` | 🏦 퇴직금 → IRP 이전 시뮬레이션 | `severance.js` |
| 계산기 | `nhis.html` | 🩺 퇴직 후 건강보험 — 임의계속가입 vs 지역가입자 | `engine.js`, `nhis.js` |
| 계산기 | `bridge.html` | 🌉 소득 공백 브리지 플래너 | `bridge.js` |
| 계산기 | `retire-plan.html` | 📆 정년 준비 일정 | `retireplan.js` |
| 계산기 | `year-end.html` | 📅 연말 점검 | `taxcredit.js`, `fincome.js`, `yearend.js` |
| 기준·검증 | `overview.html` | 🗺️ 한눈에 보기 (기준값 그래프·실수령액 비교) | `taxcredit.js`, `fincome.js`, `yearend.js`, `overview.js` |
| 기준·검증 | `rules.html` | 🧾 법령·제도 기준 | `rules.js` |
| 기준·검증 | `verify.html` | ✅ 교차 검증 표 (손계산 vs 이 도구) | `engine.js` + 계산기 모듈 6개 + `verify.js` |
| 기준·검증 | `assumptions.html` | 📐 가정·세법 기준 | — |
| 기준·검증 | `links.html` | 🔗 참고 링크 | — |
| 가이드 | `guide.html` · `manual.html` | 📖 사용 가이드 · 📘 사용자 매뉴얼 | — |
| 가이드 | `learn.html` | 📚 연금·투자 가이드 목록 | — |
| 가이드 | `learn-top3.html` · `learn-guide.html` · `learn-accounts.html` | 🏦 2026 통장 TOP3 · 🧭 연금 부자 길라잡이 · 🔻 3개 계좌 활용 전략 | `learn.css` |

모든 페이지는 공통으로 `assets/site.js`(접속 코드 게이트)와 `nav.js`(상단 메뉴, `assets/viz.css`·`viz.js` 시각화 레이어 로더)를 불러옵니다.

## 데이터 흐름

```mermaid
flowchart LR
    subgraph GATE["🔒 접근"]
        ACC[("config/access.json<br/>SHA-256 해시만")]
        SITE["assets/site.js<br/>initAuth / unlock"]
        ACC --> SITE
    end
    subgraph CORE["⚙️ 계산"]
        TR[("taxrates.js<br/>연도별 기준값")]
        ENG["engine.js<br/>시뮬레이션 엔진"]
        CS[("cases.js<br/>가이드 사례")]
        MOD["페이지 모듈<br/>app · analysis · nhis · severance · ..."]
        TR --> ENG --> MOD
        CS --> MOD
    end
    subgraph PAGES["🌐 페이지 27개"]
        SIM["simulation.html"]
        CALC["계산기 10종"]
        REF["overview · verify · rules"]
    end
    SITE --> PAGES
    MOD --> SIM
    MOD --> CALC
    MOD --> REF
    NAV["nav.js → assets/viz.js<br/>표 자동 막대·출처 패널"] --> PAGES
    subgraph SAVE["💾 저장"]
        LS[("브라우저 localStorage")]
        SRV["server.py (선택)<br/>docs/data/ 생성, .gitignore"]
        SH["share.js<br/>#s=... 공유 링크"]
    end
    SIM <--> LS
    SIM <--> SRV
    SIM <--> SH
    subgraph CI["🤖 GitHub Actions"]
        WF["test.yml<br/>push · PR · 매월 1일"]
        ST["tests/staleness.test.js<br/>기준값 갱신 기한 점검"]
        WF --> ST
    end
    ST -.->|"점검"| TR
```

> [!NOTE]
> 이 레포에는 데이터를 자동으로 **갱신하는** 워크플로가 없습니다. `test.yml`은 테스트만 돌리고, 해가 바뀌었는데 `taxrates.js`가 갱신되지 않았으면 경고하거나 실패시킵니다.

## 기능 카드

| | 기능 | 하는 일 | 근거 |
|---|---|---|---|
| 📈 | CIF 시뮬레이션 | 근로소득·국민연금·퇴직연금 DC·IRP·연금저축·개인연금·주식·주택연금과 세법·지역건보료를 통합해 은퇴 후 월 실수령액 계산 | 루트 README 소개 |
| 🚀 | 시작 마법사 | 질문에 답하면 초기값을 만들어 시뮬레이션으로 연결 | `wizard.html`, `wizard.js` |
| 🗂️ | 프리셋·사례 | 프리셋 3종(표준 균형 / 배당·연금 조기은퇴 56세 / 연기연금+주택연금), 가이드 사례 딥링크 `?case=` | 루트 README "프리셋", "페이지 주소" |
| ⚖️ | 비교·분석 | 저장 시나리오 나란히 비교, 위험 경고·스트레스·민감도 분석 | `compare.js`, `analysis.js` |
| 🧮 | 계산기 10종 | 세액공제, 금융소득, 기초연금, 국민연금 추가납부, 증여·상속세, 퇴직금 IRP, 건강보험, 소득 공백, 정년 일정, 연말 점검 | 페이지 맵 |
| ✅ | 교차 검증 | 손계산 vs 도구 결과 표, 공식 모의계산 링크 | `verify.html` |
| 🔗 | 공유 링크 | `#s=...` 인코딩(diff+압축, 입력 검증), `deflate-raw` 미지원 시 비압축 | `share.js`, 루트 README |
| 💾 | 상태 저장 | `.json` 내보내기/불러오기, 브라우저 자동저장, 선택적 로컬 서버 | 루트 README "상태 저장/복원" |

> [!WARNING]
> 접속 코드 게이트는 정적 사이트의 간단한 접근 제한이며 민감정보 보호 수단이 아닙니다. `server.py`가 만드는 `docs/data/`는 개인 재무 설정이므로 **저장소에 올리지 마세요**(루트 README).

## 어떻게 갱신하나

1. **매년 기준값**: `taxrates.js`의 `YEARS`(보험료율·건보 상하한·연금 상한)와 `UB`(실업급여 상하한)에 새 연도 값을 넣고, 미발표 값은 `partial: true`로 둡니다.
2. 값이 모두 확정되면 `LATEST`(기본 적용 연도)를 올립니다.
3. 공식 발표와 대조한 날을 `CHECKED`에 적습니다.
4. `node --test`로 확인합니다(외부 패키지 없음). `main`에 푸시하면 `test.yml`이 같은 테스트를 돌립니다.
5. **접속 코드 변경**: 새 코드의 SHA-256 해시를 계산해 `config/access.json`의 `digest`를 바꾸고 `version`을 올립니다(절차는 루트 README "접속 코드 변경 방법").

## 어디서부터 읽을까

1. **처음 쓰는 사람** → `wizard.html` → `simulation.html` → `guide.html`.
2. **결과를 믿어도 되는지 보고 싶다** → `assumptions.html` → `rules.html` → `verify.html`.
3. **특정 계산만** → 계산기 10종 중 해당 페이지.
4. **코드를 고치려면** → `taxrates.js` → `engine.js` → `app.js` → 해당 `tests/*.test.js`.

## 폴더 구조

```text
docs/
├── README.md                  ← 이 허브 문서
├── index.html · wizard.html · simulation.html · simulator.html
├── scenarios.html · compare.html
├── tax-credit.html · financial-income.html · basic-pension.html · np-extend.html · gift.html
├── severance.html · nhis.html · bridge.html · retire-plan.html · year-end.html
├── overview.html · rules.html · verify.html · assumptions.html · links.html
├── guide.html · manual.html · learn.html · learn-top3.html · learn-guide.html · learn-accounts.html
├── engine.js · taxrates.js · cases.js · app.js · analysis.js · share.js · help.js · nav.js
├── basic.js · bridge.js · compare.js · debt.js · fincome.js · gift.js · nhis.js · npextend.js
├── overview.js · retireplan.js · rules.js · scenarios.js · severance.js · taxcredit.js · verify.js · wizard.js · yearend.js
├── styles.css · learn.css · app_icon.ico · robots.txt
├── assets/                    ← site.js (게이트) · viz.js · viz.css · og-image.png
├── config/access.json         ← 접속 코드 SHA-256 해시
├── server.py · 웹_시뮬레이션_실행.bat · 실행방법_안내.txt   ← 로컬 서버(선택)
└── (data/)                    ← 로컬 서버가 생성, .gitignore로 제외
```
