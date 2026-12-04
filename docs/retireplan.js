/* 정년 준비 일정 — 생년월과 퇴직일을 넣으면 퇴직 전후 할 일과 기한을 날짜순으로 만듭니다.
 * 기준(2026년 12월 확인):
 *  - 국민연금 노령연금 지급개시: 1961~64년생 63세, 1965~68년생 64세, 1969년생 이후 65세. 조기노령연금은 최대 5년 앞당김(1년당 6% 감액),
 *    연기는 최대 5년(1년당 7.2% 가산). (국민연금공단 안내)
 *  - 구직급여(실업급여) 수급기간: 이직일 다음 날부터 12개월. 지나면 남은 급여 소멸. 정년퇴직도 비자발적 이직. (고용보험법 제48조)
 *  - 기초연금: 만 65세 생일이 속한 달의 1개월 전부터 신청, 신청한 달부터 지급(소급 없음). (기초연금 안내)
 *  - 건강보험 임의계속가입: 퇴직 후 첫 지역보험료 납부기한에서 2개월 이내 신청, 최대 36개월. (rules.js nhis-continue)
 *  - 연금저축·IRP 연금 수령: 55세 이후(가입 5년 이상). 퇴직금을 연금으로 받으면 퇴직소득세 30% 감면(11년차부터 40%). (rules.js)
 *  - 국민연금 임의계속가입: 60세 이후 65세 전까지 신청. (rules.js np-extend)
 * 정확한 날짜·자격은 각 기관에서 확인해야 합니다. 이 도구는 놓치기 쉬운 순서를 보여 주는 용도입니다. */
(function (global) {
  "use strict";

  function npAges(birthYear) {
    var y = Number(birthYear);
    if (y >= 1969) return { normal: 65, early: 60 };
    if (y >= 1965) return { normal: 64, early: 59 };
    if (y >= 1961) return { normal: 63, early: 58 };
    if (y >= 1957) return { normal: 62, early: 57 };
    return { normal: 61, early: 56 };
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function ym(d) { return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월"; }
  function mk(y, m, d) { return new Date(y, m, d, 12); }
  function addMonths(d, n) { var r = mk(d.getFullYear(), d.getMonth() + n, 1); var last = mk(r.getFullYear(), r.getMonth() + 1, 0).getDate(); return mk(r.getFullYear(), r.getMonth(), Math.min(d.getDate(), last)); }
  function addDays(d, n) { return mk(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function parseYM(s) { var m = /^(\d{4})-(\d{1,2})/.exec(String(s || "")); return m ? { y: +m[1], m: +m[2] } : null; }
  function parseDate(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); return m ? mk(+m[1], +m[2] - 1, +m[3]) : null; }
  function monthsBetween(a, b) { return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()); }
  function span(months) { var y = Math.floor(months / 12), m = months % 12; return (y ? y + "년" : "") + (y && m ? " " : "") + (m ? m + "개월" : "") || "0개월"; }

  /** 기본 퇴직일: 만 60세가 되는 달의 말일(회사마다 다르니 직접 고치도록 안내) */
  function defaultRetireDate(birthYM) {
    var b = parseYM(birthYM);
    if (!b) return "";
    return ymd(mk(b.y + 60, b.m, 0));
  }

  /**
   * @param {object} input birthYM('YYYY-MM'), retireDate('YYYY-MM-DD'), pensionType('db'|'dc'|'none'), spouseWorking(bool), reemploy(bool)
   * @param {Date} [today]
   * @returns {{ok:boolean, error?:string, summary:object, items:Array, phases:Array}}
   */
  function plan(input, today) {
    var now = today && typeof today.getFullYear === "function" ? mk(today.getFullYear(), today.getMonth(), today.getDate()) : (function () { var t = new Date(); return mk(t.getFullYear(), t.getMonth(), t.getDate()); })();
    var b = parseYM(input.birthYM), retire = parseDate(input.retireDate);
    if (!b || b.y < 1940 || b.m < 1 || b.m > 12) return { ok: false, error: "생년월을 입력하세요(예: 1971-05)." };
    if (!retire) return { ok: false, error: "퇴직(정년) 예정일을 입력하세요." };
    var ageAt = function (d) { return d.getFullYear() - b.y - ((d.getMonth() + 1) < b.m ? 1 : 0); };
    var birthMonthAt = function (age) { return mk(b.y + age, b.m - 1, 1); };
    var np = npAges(b.y);
    var npStart = birthMonthAt(np.normal), npEarly = birthMonthAt(np.early);
    var retireAge = ageAt(retire);
    var dayAfter = addDays(retire, 1);
    var ubEnd = addDays(addMonths(retire, 12), 0); // 이직일 다음 날부터 12개월 → 퇴직일 + 12개월
    var gapMonths = Math.max(0, monthsBetween(retire, npStart));
    var bp65 = birthMonthAt(65), bpApply = addMonths(bp65, -1);
    var age55 = birthMonthAt(55), age60 = birthMonthAt(60);
    var items = [];
    var add = function (o) { items.push(o); };
    var lastWorkYearEnd = mk(retire.getFullYear(), 11, 31);

    // 퇴직 전
    if (retire > now) {
      add({ date: now, phase: "before", key: "np-check", title: "국민연금 예상액 조회", body: "‘내 곁에 국민연금’ 앱이나 국민연금공단 누리집에서 내 예상 연금액과 가입기간을 확인하세요. 시뮬레이션의 국민연금 금액에 넣습니다.", link: "https://www.nps.or.kr/", linkText: "국민연금공단" });
      add({ date: addMonths(retire, -6) > now ? addMonths(retire, -6) : now, phase: "before", key: "sev", title: input.pensionType === "db" ? "퇴직금(DB형) 예상액과 받을 방법 정하기" : input.pensionType === "dc" ? "퇴직연금(DC형) 잔액과 받을 방법 정하기" : "퇴직금 예상액 확인", body: "퇴직금을 IRP로 받아 연금으로 나눠 받으면 퇴직소득세가 30% 줄어듭니다(11년차부터 40%). " + (retireAge < 55 ? "55세 전에 퇴직하면 원칙적으로 IRP로 받습니다." : "55세 이후 퇴직은 일시금도 가능하지만 세금을 비교해 보세요."), link: "severance.html", linkText: "퇴직금 IRP 이전 계산" });
      add({ date: addMonths(retire, -3) > now ? addMonths(retire, -3) : now, phase: "before", key: "irp-open", title: "퇴직금 받을 IRP 계좌 준비", body: "퇴직금을 받을 IRP 계좌를 미리 만들어 회사에 알려 둡니다. 수수료·상품을 비교해 고르세요.", link: "learn.html", linkText: "IRP 알아보기" });
      add({ date: addMonths(retire, -2) > now ? addMonths(retire, -2) : now, phase: "before", key: "nhis-plan", title: "퇴직 후 건강보험 정하기", body: input.spouseWorking ? "배우자가 직장에 다니면 피부양자가 될 수 있는지(연 소득 2,000만원·재산 요건) 먼저 확인하세요. 안 되면 임의계속가입과 지역가입 보험료를 비교합니다." : "임의계속가입(최대 36개월, 퇴직 전 보험료 수준)과 지역가입 보험료를 비교해 미리 정해 두세요.", link: "nhis.html", linkText: "퇴직 후 건강보험 계산" });
    }
    // 근로소득이 있는 해의 세액공제
    if (lastWorkYearEnd >= now) {
      add({ date: retire.getFullYear() === now.getFullYear() ? lastWorkYearEnd : mk(now.getFullYear(), 11, 31), phase: "before", key: "credit", title: "연금저축·IRP 세액공제 한도 채우기", body: "근로소득이 있는 해에 넣어야 세금을 돌려받습니다(연금저축 600만원, IRP 합산 900만원). 퇴직하는 해에 회사 정산 뒤 넣은 금액은 다음 해 5월 종합소득세 신고로 반영합니다.", link: "year-end.html", linkText: "연말 점검" });
    }
    // 퇴직 직후
    add({ date: dayAfter, phase: "after", key: "ub", title: "실업급여 신청(정년퇴직도 대상)", body: "고용24에서 구직 등록과 온라인 교육을 마친 뒤 고용센터에 신청합니다. 받을 수 있는 기간이 퇴직 다음 날부터 12개월이라, 늦으면 남은 급여가 사라집니다." + (input.reemploy ? " 바로 재취업하면 대상이 아닐 수 있습니다." : ""), deadline: ubEnd, link: "simulation.html#unemployment-panel", linkText: "실업급여 계산" });
    add({ date: addMonths(retire, 1), phase: "after", key: "nhis-continue", title: "건강보험 임의계속가입 신청 기한 확인", body: "퇴직 후 첫 지역보험료 고지서가 오면 그 납부기한부터 2개월 안에 신청해야 합니다. 피부양자가 되면 신청할 필요가 없습니다.", deadline: addMonths(retire, 4), deadlineNote: "대략(첫 고지서 기준)", link: "nhis.html", linkText: "퇴직 후 건강보험" });
    // 55세·60세
    add({ date: age55, phase: "bridge", key: "pension-55", title: "연금저축·IRP 연금 받기 시작 가능(55세)", body: "가입 5년이 지났다면 55세부터 연금으로 받을 수 있습니다. 국민연금 전 소득 공백을 메우는 첫 재원입니다.", link: "bridge.html", linkText: "소득 공백 브리지" });
    add({ date: age60, phase: "bridge", key: "np-60", title: "국민연금 의무 가입 끝(60세) — 더 낼지 결정", body: "60세 이후에도 65세 전까지 임의계속가입으로 보험료를 더 내면 연금이 늘어납니다(보험료 전액 본인 부담).", link: "np-extend.html", linkText: "국민연금 추가 납부 계산" });
    add({ date: npEarly, phase: "bridge", key: "np-early", title: "국민연금 조기 수령 가능(" + np.early + "세)", body: "최대 5년 앞당길 수 있지만 1년에 6%씩, 평생 줄어든 금액을 받습니다. 다른 재원으로 버틸 수 있으면 신중하게 고르세요.", link: "simulation.html", linkText: "시뮬레이션에서 비교" });
    // 국민연금·기초연금
    add({ date: addMonths(npStart, -3), phase: "pension", key: "np-claim", title: "국민연금 받기 신청 준비", body: "받기 시작할 시기(그대로·미루기)를 정하고 국민연금공단에 청구합니다. 연기하면 1년에 7.2%씩 늘어납니다(최대 5년).", link: "https://www.nps.or.kr/", linkText: "국민연금공단" });
    add({ date: npStart, phase: "pension", key: "np-start", title: "국민연금 받기 시작(" + np.normal + "세, " + b.y + "년생)", body: "1969년생 이후는 65세, 1965~68년생 64세, 1961~64년생 63세부터입니다.", link: "simulation.html", linkText: "시뮬레이션" });
    add({ date: bpApply, phase: "pension", key: "bp", title: "기초연금 신청 시작(65세 생일 달 한 달 전)", body: "소득·재산이 기준 이하이면 받을 수 있습니다. 신청한 달부터 나오고 지난 달 몫은 소급되지 않으니 미리 신청하세요.", deadline: addDays(addMonths(bp65, 1), -1), deadlineNote: "생일 달이 끝나기 전에 신청해야 그 달부터 받음", link: "basic-pension.html", linkText: "기초연금 모의 판정" });

    items.sort(function (a, c) { return a.date - c.date; });
    items.forEach(function (it) {
      it.dateStr = ymd(it.date); it.ym = ym(it.date); it.age = ageAt(it.date);
      it.status = it.deadline && it.deadline < now ? "missed" : it.date < now && !it.deadline ? "past" : monthsBetween(now, it.date) <= 3 ? "soon" : "later";
      if (it.deadline) it.deadlineStr = ymd(it.deadline);
    });
    return {
      ok: true,
      summary: {
        birthYear: b.y, retireDate: ymd(retire), retireAge: retireAge,
        daysToRetire: Math.round((retire - now) / 86400000),
        npStartAge: np.normal, npEarlyAge: np.early, npStart: ym(npStart), npStartDate: ymd(npStart),
        gapMonths: gapMonths, gapText: span(gapMonths),
        bpApply: ym(bpApply), ubEnd: ymd(ubEnd),
      },
      items: items,
      marks: { now: now, retire: retire, age55: age55, age60: age60, npEarly: npEarly, npStart: npStart, bp65: bp65, ubEnd: ubEnd, end: birthMonthAt(Math.max(np.normal, 65) + 1) },
    };
  }

  /** 달력(.ics) 파일 내용: 각 할 일을 하루 일정으로 */
  function toICS(res) {
    var esc = function (s) { return String(s).replace(/\\/g, "\\\\").replace(/[,;]/g, function (c) { return "\\" + c; }).replace(/\n/g, "\\n"); };
    var d8 = function (s) { return s.replace(/-/g, ""); };
    var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//pension//retire-plan//KO", "CALSCALE:GREGORIAN"];
    res.items.forEach(function (it, i) {
      var next = new Date(it.date.getTime() + 86400000);
      lines.push("BEGIN:VEVENT", "UID:retire-" + it.key + "-" + d8(it.dateStr) + "-" + i + "@pension", "DTSTAMP:" + d8(ymd(new Date())) + "T000000Z",
        "DTSTART;VALUE=DATE:" + d8(it.dateStr), "DTEND;VALUE=DATE:" + d8(ymd(next)),
        "SUMMARY:" + esc("[노후 준비] " + it.title),
        "DESCRIPTION:" + esc(it.body + (it.deadlineStr ? " 기한: " + it.deadlineStr : "")), "END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }

  global.SimulatorRetirePlan = { plan: plan, npAges: npAges, defaultRetireDate: defaultRetireDate, toICS: toICS };
})(typeof window !== "undefined" ? window : globalThis);
