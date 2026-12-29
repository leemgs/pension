<p align="center">
  <img src="assets/repo-logo.svg" alt="pension logo" width="100%">
</p>

# pension

노후 현금흐름(CIF) 시뮬레이션 (FI · CIF Simulator): 연금·세금·건보료를 반영한 월 실수령액 계산 도구입니다.

근로소득, 국민연금, 퇴직연금 DC, IRP, 연금저축, 개인연금, 주식투자, 주택연금과
현행 세법·지역건보료를 통합 반영하여 은퇴 후 현금흐름을 시뮬레이션합니다.

## 구조

```
.
├── .github/workflows/test.yml   # 푸시·PR마다 테스트 실행(GitHub Actions)
├── tests/
│   ├── engine.test.js           # 계산 엔진 단위 테스트
│   ├── analysis.test.js         # 경고·스트레스·비교·인출방식·몬테카를로 테스트
│   ├── share.test.js            # 공유 링크 왕복·안전성 검증
│   ├── events.test.js           # 생애 이벤트(일시 수입·지출) 검증
│   ├── spending.test.js         # 생활비 곡선(지출 모델) 검증
│   ├── wizard.test.js           # 시작 마법사 검증
│   ├── verify.test.js           # 교차 검증 표의 손계산 일치 검증
│   ├── care.test.js             # 의료·돌봄 비용(연 추가 인상 이벤트) 검증
│   ├── gift.test.js             # 증여세·상속세 간이 계산 검증
│   ├── uipanels.test.js         # 옵션 패널 접기/펼치기·플랜 신호등 연결 검증
│   ├── npcut.test.js            # 조기 수령 중 소득 감액(옵션) 검증
│   ├── npextend.test.js         # 국민연금 추가 납부 계산 검증
│   ├── housing.test.js          # 주택 매각(다운사이징·월세 전환)·주택 활용 비교 검증
│   ├── risk.test.js             # 위험 시나리오(순서 위험·물가·장수·의료비) 검증
│   ├── bpsim.test.js            # 기초연금 시뮬레이션 반영·자동 판정 검증
│   ├── nhiscont.test.js         # 건강보험 임의계속가입(시뮬레이션 통합) 검증
│   ├── optimize.test.js         # 연금 수령 순서·시기 추천(인출 타임라인·차이 설명) 검증
│   ├── unemployment.test.js     # 실업급여(구직급여) 계획·조기재취업수당 검증
│   ├── spouse.test.js           # 부부 합산(배우자 소득·세금·피부양자) 검증
│   ├── basic.test.js            # 기초연금 모의판정 검증
│   ├── debt.test.js             # 대출 계산·반복 이벤트 검증
│   ├── workphases.test.js       # 재취업 근로 구간(단계·쉼·겹침) 검증
│   ├── rules.test.js            # 법령·제도 기준 표와 코드 값 일치 검증
│   ├── nhis.test.js             # 퇴직 후 건강보험 비교 검증
│   ├── severance.test.js        # 퇴직소득세·연금수령 세금 검증
│   ├── bridge.test.js           # 소득 공백 브리지 계산 검증
│   ├── fincome.test.js          # 금융소득 계산 검증
│   ├── taxcredit.test.js        # 세액공제 계산기 검증
│   ├── access.test.js           # 접속 코드 게이트 검증
│   ├── isa.test.js              # ISA 계좌 모델 검증
│   ├── verification.test.js     # 세금·건보료 손계산/공표값 검증
│   ├── cases2.test.js           # 가이드 사례(4% 법칙·은퇴 설계) 재현 검증
│   ├── cases3.test.js           # 건강보험료 절감 사례 검증
│   ├── cases4.test.js           # 인출 전략 사례(연 1,500만원 한도 등) 손계산 비교
│   ├── retire55.test.js         # 55세 퇴직 사례 검증
│   ├── scenarios.test.js        # 시나리오 페이지 주제 묶음·비교 링크 검증
│   ├── overview.test.js         # 한눈에 보기(기준값 그래프·실수령액 비교) 검증
│   ├── retireplan.test.js       # 정년 준비 일정 검증
│   ├── yearend.test.js          # 연말 점검 검증
│   ├── staleness.test.js        # 기준값(taxrates.js) 갱신 기한 점검
│   └── site.test.js             # 내부 링크·앵커·메타 무결성
└── docs/
    ├── robots.txt               # 검색엔진 색인 차단 (모든 페이지에 noindex 메타도 포함)
    ├── assets/site.js           # 접속 코드 게이트 (initAuth / unlock)
    ├── config/access.json       # 접속 코드의 SHA-256 해시 (평문 저장 안 함)
    ├── share.js                 # 공유 링크 인코딩/복원 (#s=..., diff+압축, 입력 검증)
    ├── wizard.html              # 시작 마법사 (질문 → 초기값, 보기 전용으로 열림)
    ├── wizard.js                # 마법사 로직(답변 → 상태 변환·검증)
    ├── index.html               # 홈: 모든 메뉴를 카드로 고르는 첫 화면 (진입점)
    ├── simulation.html          # 시뮬레이션
    ├── simulator.html           # 예전 주소 → simulation.html로 이동(리다이렉트)
    ├── scenarios.html           # 시나리오 소개 (?preset=1~3 딥링크)
    ├── compare.html             # 저장 시나리오 나란히 비교
    ├── taxrates.js              # 연도별 보험료율·기준값 (2024~2027)
    ├── help.js                  # 입력 항목 도움말 문구
    ├── cases.js                 # 가이드 사례 32종(55세 퇴직·연금저축·ISA·국민연금·월배당·4% 법칙·은퇴 설계·건강보험료·인출 전략) 재현용 상태
    ├── scenarios.js             # 시나리오 페이지 주제별 목록·검색 렌더링
    ├── analysis.js              # 위험 경고·비교·스트레스·민감도 분석
    ├── compare.js               # 비교 페이지 로직
    ├── guide.html               # 사용 가이드 (빠른 시작)
    ├── manual.html              # 사용자 매뉴얼 (용어·입력 항목·결과 해석·활용)
    ├── assumptions.html         # 가정·세법 기준
    ├── links.html               # 참고 링크 (공식 사이트 모음)
    ├── financial-income.html    # 금융소득 2,000만원 기준선 관리
    ├── basic-pension.html · basic.js  # 기초연금 모의판정(소득인정액·선정기준액)
    ├── verify.html · verify.js  # 교차 검증 표(손계산 vs 이 도구, 공식 모의계산 링크)
    ├── gift.html · gift.js      # 증여세·상속세 간이 계산
    ├── np-extend.html · npextend.js  # 국민연금 추가 납부(임의계속가입) 효과 계산
    ├── debt.js                  # 대출 상환 계산(원리금균등·원금균등)
    ├── rules.html · rules.js    # 법령·제도 기준 표(값·기준 시점·근거·확인 상태·변동성)
    ├── nhis.js                  # 퇴직 후 건강보험(임의계속 vs 지역가입자·피부양자) 계산·화면
    ├── severance.js             # 퇴직금 → IRP 이전·퇴직소득세 계산·화면
    ├── bridge.js                # 소득 공백 브리지 플래너(퇴직~연금 수령 전) 계산·화면
    ├── fincome.js               # 금융소득 계산 로직(비교과세)
    ├── overview.html · overview.js       # 한눈에 보기(연도별 기준값 SVG 그래프·실수령액 비교)
    ├── retire-plan.html · retireplan.js  # 정년 준비 일정(생년월·퇴직일 → 할 일·기한)
    ├── year-end.html · yearend.js        # 연말 점검(세액공제 한도·ISA 이전 기한 등)
    ├── tax-credit.html          # 연말정산 세액공제 계산기 (연금저축·IRP·ISA 이전)
    ├── taxcredit.js             # 세액공제 계산 로직
    ├── learn.html               # 연금·투자 가이드 목록
    ├── learn-top3.html          # 2026 통장 TOP3 (ISA·연금저축·IRP)
    ├── learn-guide.html         # 연금 부자 길라잡이
    ├── learn-accounts.html      # 3개 계좌 활용 전략
    ├── learn.css                # 가이드 페이지 스타일
    ├── nav.js                   # 공통 상단 메뉴
    ├── app.js                   # UI 로직
    ├── engine.js                # 시뮬레이션 계산 엔진
    ├── styles.css               # 스타일
    ├── app_icon.ico · assets/og-image.png  # 아이콘·공유 미리보기 이미지
    ├── server.py                # 로컬 자동저장 서버 (선택, 같은 PC의 이 페이지에서 온 요청만 저장)
    ├── data/                    # 로컬 서버가 만드는 저장 데이터(.gitignore, 저장소에는 없음)
    ├── 웹_시뮬레이션_실행.bat    # Windows용 로컬 서버 실행
    └── 실행방법_안내.txt
pension_before_after.docx        # 이전 패키지(FI_CIF_Web_Package_.zip) 대비 변경 비교 문서(Word)
```

> ⚠️ **면책 고지:** 결과는 입력 가정에 따른 참고용 추정치이며 세무·재무 자문이 아닙니다.
> 세법·보험료율 기준은 2024~2027년 값(2027년은 일부 미확정)이며 매년 개정될 수 있으니 공식 자료로 확인하세요.

## 접속 코드 (접근 제한)

사이트는 초대받은 사용자를 위한 정보 공간이라 모든 페이지가 **접속 코드 입력 화면**으로 시작합니다.
기본으로 2개의 코드(`primary`, `guest`)가 설정되어 있고, 코드 자체(평문)는 저장소 어디에도 없습니다.

- **구현:** `docs/assets/site.js`의 `initAuth()` / `unlock()`
- **설정:** `docs/config/access.json`에 접속 코드의 **SHA-256 해시(digest)만** 저장
- **동작:** 입력한 코드를 브라우저에서 SHA-256으로 해시해 `access.json`의 digest와 비교하고, 일치하면 그 digest를 `localStorage`의 leemgs.github.io 공통 키 `leemgs_pages_access_v1`에 기록합니다(막힌 환경은 `sessionStorage`로 폴백). 같은 origin의 다른 프로젝트 사이트와 허용 상태를 공유하므로 브라우저를 다시 열어도 유지되며, 상단 메뉴의 "🔒 잠금" 버튼으로 이 브라우저의 허용을 해제할 수 있습니다.

> ⚠️ **정적 사이트의 간단한 접근 제한이며, 민감정보 보호 목적이 아닙니다.** 해시가 클라이언트에 노출되므로(짧은 코드는 해시만으로 역추적할 수 있습니다) 진짜 보안 경계로 사용하지 마세요.
> 자바스크립트를 끈 경우, 그리고 `docs/` 폴더를 `file://`로 직접 열어 쓰는 경우(이미 파일을 가진 경우)에는 적용되지 않습니다. 저장소가 공개라면 페이지 소스도 누구나 볼 수 있습니다.

### 접속 코드 변경 방법

1. 새 코드를 정합니다.
2. SHA-256 해시를 계산합니다.
   ```bash
   node -e "const c=require('crypto');console.log(c.createHash('sha256').update('새코드').digest('hex'))"
   ```
3. `docs/config/access.json`의 `digest` 값을 교체하고 `version`을 올립니다.

보충 설명:
- `codes` 배열의 항목 하나가 코드 하나입니다. 코드를 추가하려면 `{ "label": "이름", "digest": "해시" }` 항목을 더하고, 폐기하려면 해당 항목을 지웁니다.
- 이전 코드의 digest를 `codes`에서 지우면 그 코드로 허용된 브라우저도 무효가 되어 새 코드로 다시 입력해야 합니다. (현재 `site.js`는 `version` 값만으로는 허용 상태를 무효화하지 않습니다.)
- 코드 앞뒤 공백은 무시되고 대소문자는 구분됩니다. 길고 추측하기 어려운 코드를 쓰세요.
- 코드를 바꾼 뒤 `main`에 반영되면(GitHub Pages 배포 후) 새 설정이 적용됩니다. 브라우저는 설정 파일을 캐시 없이 읽습니다.

## 실행 방법

- **간단 실행:** `docs/index.html`(홈)을 크롬/엣지 등 브라우저에서 엽니다. 시뮬레이션은 `docs/simulation.html`입니다.
  Python 없이 단독으로 동작하며, 브라우저 자동저장을 사용합니다.
- **로컬 서버 실행(Python):**
  ```bash
  cd docs
  python3 server.py
  ```
  Windows에서는 `웹_시뮬레이션_실행.bat`을 더블클릭해도 됩니다.

## 페이지 주소

각 메뉴는 고유한 `.html` 주소로 바로 접속할 수 있습니다.

| 메뉴 | 주소 |
|------|------|
| 시작 마법사 | `docs/wizard.html` |
| 홈 (전체 메뉴) | `docs/index.html` |
| 시뮬레이션 | `docs/simulation.html` |
| 시나리오 | `docs/scenarios.html` |
| 시나리오 비교 | `docs/compare.html` |
| 사용 가이드 | `docs/guide.html` |
| 사용자 매뉴얼 | `docs/manual.html` |
| 가정·세법 기준 | `docs/assumptions.html` |
| 참고 링크 | `docs/links.html` |
| 세액공제 계산기 | `docs/tax-credit.html` |
| 금융소득 관리 | `docs/financial-income.html` |
| 연말 점검 | `docs/year-end.html` |
| 정년 준비 일정 | `docs/retire-plan.html` |
| 한눈에 보기 (기준값 흐름·연도별 그래프·실수령액 비교) | `docs/overview.html` |
| 법령·제도 기준 | `docs/rules.html` |
| 교차 검증 | `docs/verify.html` |
| 소득 공백 브리지 | `docs/bridge.html` |
| 기초연금 | `docs/basic-pension.html` |
| 국민연금 추가납부 | `docs/np-extend.html` |
| 증여세·상속세 | `docs/gift.html` |
| 퇴직금 IRP 이전 | `docs/severance.html` |
| 퇴직 후 건강보험 | `docs/nhis.html` |
| 연금·투자 가이드 | `docs/learn.html` (하위: `learn-top3.html`, `learn-guide.html`, `learn-accounts.html`) |

예전 주소(`index.html?preset=1`, `index.html#s=...` 공유 링크 등)는 홈이 자동으로 시뮬레이션으로 넘겨 줍니다.
공유 링크는 복원 크기를 먼저 검사하며, 브라우저가 `deflate-raw` 압축을 지원하지 않으면 비압축 링크를 생성합니다.
시뮬레이션 안의 영역은 `simulation.html#kpi-area`, `#cif-chart`, `#detail-table`, `#target-panel`, `#settings-panel`, `#scenario-panel`로,
시나리오는 `simulation.html?preset=1`~`3`, 가이드 사례는 `simulation.html?case=pension-55` / `?case=pension-65`, 사례 비교는 `compare.html?cases=pension-55,pension-65`로 바로 열 수 있습니다.

## 프리셋

| # | 프리셋 |
|---|--------|
| 1 | 표준 균형 은퇴 플랜 (기본) |
| 2 | 배당·연금 조기은퇴 플랜 (56세) |
| 3 | 연기연금 + 주택연금 극대화 플랜 |

## 상태 저장/복원

상단의 **상태 파일 내보내기/불러오기(.json)** 버튼으로 현재 설정과 프리셋을 백업·복원할 수 있습니다.

- 브라우저에서 바로 열면 설정은 그 브라우저의 `localStorage`에만 저장됩니다.
- `server.py`로 실행하면 `docs/data/`에 `last_state.json`, `embedded_state.js`, `presets/*.json`이 만들어집니다.
  이 파일들은 개인 재무 설정이므로 `.gitignore`로 제외되어 있습니다. **저장소에 올리지 마세요**(GitHub Pages로 그대로 공개됩니다).
- 저장 데이터가 없으면 시뮬레이션은 최신 기준 연도의 기본값과 내장 샘플 프리셋 3종으로 시작합니다.
- 로컬 서버는 `127.0.0.1`/`localhost`에서 같은 페이지가 보낸 JSON 요청만 저장합니다. 다른 웹사이트가 보낸 요청은 403으로 거부합니다.

## 기준값 갱신 (매년)

보험료율·최저/최고 보험료·실업급여 상하한 같은 해마다 바뀌는 값은 `docs/taxrates.js` 한 곳에 연도별로 있습니다.

1. 새 연도 값을 `YEARS`(보험료율·건보 상하한·연금 상한)와 `UB`(실업급여 상하한, 이직 연도 기준)에 넣습니다. 아직 발표 전인 값이 있으면 `partial: true`로 둡니다.
2. 값이 모두 확정되면 `LATEST`(기본 적용 연도)를 올립니다.
3. 공식 발표와 대조한 날을 `CHECKED`에 적습니다.

`tests/staleness.test.js`가 이 값을 점검합니다. 해가 바뀌었는데 기본 연도가 지난해이거나 대조 후 6개월이 지나면 GitHub Actions에 경고를 남기고,
올해 값이 아예 없거나 12개월이 지나면 테스트가 실패합니다. 워크플로는 매월 1일에도 자동 실행됩니다. 시뮬레이션의 "보험료율 기준 연도" 아래에도 같은 안내가 뜹니다.

## 배포 패키지

예전의 `FI_CIF_Web_Package_.zip`은 저장소에서 뺐습니다. 오프라인용 묶음이 필요하면 `docs/` 폴더를 그대로 압축하거나
GitHub **Releases**에 올려 배포하세요(저장소의 최신 코드와 어긋나지 않도록).

## 테스트

계산 엔진(`docs/engine.js`)의 세금·공제 함수와 시뮬레이션 불변식을 검증합니다. (Node 18+)

```bash
node --test
```

외부 패키지(`package.json`)가 없어 설치 없이 바로 실행됩니다. 테스트는 `vm` 샌드박스에 `docs/*.js`를 불러와 검증합니다.

GitHub Actions(`.github/workflows/test.yml`, Node 22)가 `main` 푸시와 모든 PR, 매월 1일 예약 실행에서 같은 테스트를 자동 실행합니다.
