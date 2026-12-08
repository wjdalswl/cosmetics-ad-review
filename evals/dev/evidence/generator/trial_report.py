"""가상 시험기관(다온피부임상센터)의 인체적용시험 최종보고서 HTML을 사례 설정에 따라 만든다.
식약처 「화장품 표시·광고 실증을 위한 시험방법 가이드라인」(2012) 제1장 피부보습의 항목 구성을 따른다.
build()는 HTML과 함께, 정답 인용에 쓰는 문구(phrases)를 돌려준다. 인용 문구는 HTML에 들어간 문자열 그대로다."""
from html import escape

BASE = dict(
    short_name="담결 세라 장벽 크림",   # 제목·결론에 쓰는 제품명
    product_display="담결 세라 장벽 크림",  # 표지·2.1의 제품명
    formula="F-2026-0417-R3", lot="P260812", mfg_date="2026-08-12",
    form="백색 O/W 크림, 60ml 튜브 (시험용 무표시 용기로 재충전)",
    usage="single",            # single | twice_daily
    n_times=7,                 # 7: 120시간까지, 4: 48시간까지
    show_pct=True, show_p=True,
    merge_96_120=False,        # 96·120시간 열 제목 병합 (모호한 표)
    text_results=True,         # 요약·결론에 결과 수치를 문장으로 쓰는지
    appendix=True,
    break_before_results=False,
)

ALL_TIMES = ["도포 전", "도포 30분 후", "24시간 후", "48시간 후", "72시간 후", "96시간 후", "120시간 후"]


def e(s):
    return escape(str(s), quote=False)


def build(cfg_in, data):
    c = dict(BASE, **cfg_in)
    nt = c["n_times"]
    times = ALL_TIMES[:nt]
    T, C = data["test"][:nt], data["ctrl"][:nt]
    last = times[-1]                       # 예: "120시간 후"
    last_h = last.replace(" 후", "")       # 예: "120시간"
    fade = data["profile"] == "fade"
    tl, cl = T[-1], C[-1]

    def ptxt(p):
        return f"p{p}" if p.startswith("<") else f"p={p}"

    ph = {}
    ph["product_cell"] = f'{c["product_display"]} (처방 번호 {c["formula"]}, Lot {c["lot"]})'
    if c["usage"] == "single":
        ph["usage"] = "시험 제품 18 mg(2 mg/cm²)을 시험 부위에 1회 도포하였다"
        apply_bullet = f'도포: 시험담당자가 {ph["usage"]}. 이후 측정 종료까지 추가 도포는 하지 않았다.'
        design = "아침·저녁 세안 후 적당량을 펴 바름. 본 시험은 1회 사용 후 지속 효과를 확인하기 위해 1회 도포로 설계함"
        title = f'{e(c["short_name"])} 1회 도포에 따른<br>피부 보습 지속 효과 평가'
        purpose = f"시험 제품을 1회 도포한 뒤 {last_h}까지 피부 수분량이 유지되는지 평가한다."
        how = "시험 제품을 2 mg/cm²로 1회 도포하고"
        cond_limit = "시험 제품의 일반 용법(1일 2회)이 아닌 1회 도포 조건의 결과이다."
        handling = "시험 제품은 시험담당자가 직접 도포하였으며 피험자에게 지급하지 않았다. 사용 후 남은 제품은 2026-09-30 전량 회수하여 수량을 확인하고 의뢰기관에 반환하였다."
    else:
        ph["usage"] = "5일간 1일 2회(아침·저녁) 시험 부위에 도포하였다"
        apply_bullet = f'도포: 피험자가 시험 시작일부터 {ph["usage"]}. 1회 도포량은 18 mg(2 mg/cm²)이며, 120시간 측정은 마지막 도포 후 약 12시간에 해당한다.'
        design = "아침·저녁 세안 후 적당량을 펴 바름. 본 시험은 제품 용법에 따라 1일 2회 반복 도포로 설계함"
        title = f'{e(c["short_name"])} 반복 도포에 따른<br>피부 보습 효과 평가'
        purpose = f"시험 제품을 1일 2회 반복 도포하며 {last_h}까지 피부 수분량 변화를 평가한다."
        how = "시험 제품을 1일 2회(아침·저녁) 5일간 도포하고"
        cond_limit = "1회 도포가 아닌 1일 2회 반복 도포 조건의 결과이다."
        handling = "시험 제품은 피험자에게 지급하였고 사용 일지로 도포 순응도를 확인하였다(순응도 100%). 시험 종료 후 2026-09-30 전량 회수하여 잔량을 확인하고 의뢰기관에 반환하였다."

    ph["timepoints"] = f"{last} (총 {nt}회)"
    ph["result_value"] = f'{tl["mean"]} ± {tl["sd"]}'

    # 7장 결과 문장
    if c["merge_96_120"]:
        result_sentence = "시험 부위는 도포 30분 후 가장 높았고 이후 점차 감소하였다."
        ph["result_sentence"] = None
    elif fade:
        ph["result_sentence"] = f'{last}에는 도포 전과 유의한 차이가 없었다({ptxt(tl["p"])})'
        result_sentence = f'시험 부위는 도포 30분 후 {T[1]["change"]}로 가장 높았고, 96시간 후까지 도포 전보다 유의하게 높았으나 {ph["result_sentence"]}.'
    else:
        chg = f'{tl["change"].lstrip("+")} ' if c["show_pct"] else ""
        sig = f'({ptxt(tl["p"])})' if c["show_p"] else ""
        ph["result_sentence"] = f"{last}에도 도포 전보다 {chg}높았다{sig}"
        first = f'시험 부위는 도포 30분 후 {T[1]["change"]}로 가장 높았고' if c["show_pct"] else "시험 부위는 도포 30분 후 가장 높았고"
        result_sentence = f'{first} 이후 점차 감소하였으나, {ph["result_sentence"]}.'
        if c["show_p"]:
            result_sentence += " 모든 측정 시점에서 시험 부위의 변화량이 대조 부위보다 유의하게 컸다."

    # 요약·결론 문장
    if not c["text_results"]:
        sum_result = "시점별 피부 수분량과 통계 분석 결과는 7장에 제시하였다. 이상반응은 관찰되지 않았다."
        sum_concl = "결과는 7장에 제시하였다."
        concl = "시험 부위의 피부 수분량은 도포 후 증가하였으며, 시점별 결과는 7장에 제시하였다. 이상반응은 없었다."
    elif fade:
        sum_result = (f'시험 부위의 피부 수분량은 96시간 후까지 도포 전보다 유의하게 높았으나, {last}에는 유의한 차이가 없었다'
                      f'({ptxt(tl["p"])}). 무도포 대조 부위는 모든 시점에서 유의한 변화가 없었다. 이상반응은 관찰되지 않았다.')
        sum_concl = f"시험 제품은 1회 도포 후 96시간까지 전완 내측 피부의 수분량을 도포 전보다 유의하게 높게 유지하였으며, {last_h} 시점에서는 유의한 차이가 없었다."
        concl = sum_concl + " 이상반응은 없었다."
    else:
        chg = f' {tl["change"].lstrip("+")}' if c["show_pct"] else ""
        sig = f' 통계적으로 유의하였다({ptxt(tl["p"])})' if c["show_p"] else ""
        joiner = "높았으며" if c["show_p"] else "높았다"
        sum_result = f'시험 부위의 피부 수분량은 도포 전 {T[0]["mean"]} A.U.에서 {last} {tl["mean"]} A.U.로{chg} {joiner}{sig}.'
        sum_result += (f' 무도포 대조 부위는 모든 시점에서 유의한 변화가 없었다({last} {ptxt(cl["p"])}).' if c["show_p"]
                       else " 무도포 대조 부위는 뚜렷한 변화가 없었다.")
        sum_result += " 이상반응은 관찰되지 않았다."
        how_long = "1회 도포 후" if c["usage"] == "single" else "1일 2회 반복 도포 시"
        adv = "유의하게 " if c["show_p"] else ""
        sum_concl = f"시험 제품은 {how_long} {last_h}까지 전완 내측 피부의 수분량을 도포 전보다 {adv}높게 유지하였다."
        concl = sum_concl + " 이상반응은 없었다."

    # 결과 표
    def p_or_dash(v):
        return e(v) if v else "-"

    def vertical_table(rows):
        head = '<tr><th style="width:26%">측정 시점</th><th class="r">피부 수분량</th>'
        head += '<th class="r">도포 전 대비 변화율</th>' if c["show_pct"] else ""
        head += '<th class="r">p값 (도포 전 대비)</th>' if c["show_p"] else ""
        body = []
        for r in rows:
            tr = f'<tr><td>{r["time"]}</td><td class="r">{r["mean"]} ± {r["sd"]}</td>'
            tr += f'<td class="r">{p_or_dash(r["change"])}</td>' if c["show_pct"] else ""
            tr += f'<td class="r">{p_or_dash(r["p"])}</td>' if c["show_p"] else ""
            body.append(tr + "</tr>")
        return f'<table class="keep">{head}</tr>{"".join(body)}</table>'

    def merged_table(rows):
        heads = "".join(f'<th class="c">{t.replace("도포 ", "").replace(" 후", "")}</th>' for t in times[:5])
        heads += '<th class="c" colspan="2">96·120시간</th>'
        vals = "".join(f'<td class="c">{r["mean"]} ± {r["sd"]}</td>' for r in rows)
        pct = "".join(f'<td class="c">{p_or_dash(r["change"])}</td>' for r in rows)
        pv = "".join(f'<td class="c">{p_or_dash(r["p"])}</td>' for r in rows)
        return (f'<table class="keep tight"><tr><th>구분</th>{heads}</tr>'
                f'<tr><td>피부 수분량</td>{vals}</tr><tr><td>변화율</td>{pct}</tr><tr><td>p값</td>{pv}</tr></table>')

    table = merged_table if c["merge_96_120"] else vertical_table

    if c["merge_96_120"]:
        heads = "".join(f'<th class="c">{t.replace("도포 ", "").replace(" 후", "")}</th>' for t in times[1:5])
        heads += '<th class="c" colspan="2">96·120시간</th>'
        diff = (f'<table class="keep tight"><tr><th>구분</th>{heads}</tr>'
                + '<tr><td>시험 부위</td>' + "".join(f'<td class="c">{T[k]["delta"]}</td>' for k in range(1, nt)) + "</tr>"
                + '<tr><td>대조 부위</td>' + "".join(f'<td class="c">{C[k]["delta"]}</td>' for k in range(1, nt)) + "</tr>"
                + '<tr><td>p값</td>' + "".join(f'<td class="c">{e(data["diff_p"][k - 1])}</td>' for k in range(1, nt)) + "</tr></table>")
    else:
        head = '<tr><th style="width:26%">측정 시점</th><th class="r">시험 부위</th><th class="r">대조 부위</th>'
        head += '<th class="r">p값 (부위 간)</th>' if c["show_p"] else ""
        rows = []
        for k in range(1, nt):
            r = f'<tr><td>{times[k]}</td><td class="r">{T[k]["delta"]}</td><td class="r">{C[k]["delta"]}</td>'
            r += f'<td class="r">{e(data["diff_p"][k - 1])}</td>' if c["show_p"] else ""
            rows.append(r + "</tr>")
        diff = f'<table class="keep">{head}</tr>{"".join(rows)}</table>'

    if c["show_p"]:
        sw = f'(120시간 변화량 Shapiro-Wilk 검정 p={data["shapiro_p"]})' if nt == 7 else ""
        stat = (f'<p>IBM SPSS Statistics를 사용하여 기술통계를 산출하였다. 군당 피험자가 30명 이내이므로 비모수 방법을 적용하였다'
                f'{sw}.</p><ul><li>각 부위의 도포 전 대비 시점별 비교: Wilcoxon 부호순위검정</li>'
                '<li>시험 부위와 대조 부위의 변화량 비교: Wilcoxon 부호순위검정 (짝지은 표본)</li><li>유의수준: 양측 p &lt; 0.05</li></ul>')
    else:
        stat = "<p>IBM SPSS Statistics를 사용하여 기술통계(평균, 표준편차)를 산출하였다.</p>"

    time_heads = "".join(f'<th class="r">{t.replace("도포 ", "").replace(" 후", "")}</th>' for t in times)

    def raw(key, rows):
        body = "\n".join(f'<tr><td class="c">{s["id"]}</td><td class="c">{s["age"]}</td>'
                         + "".join(f'<td class="r">{v}</td>' for v in s[key][:nt]) + "</tr>" for s in data["subjects"])
        mean = '<tr class="total"><td class="c" colspan="2">평균</td>' + "".join(f'<td class="r">{r["mean"]}</td>' for r in rows) + "</tr>"
        return f'<table class="raw"><thead><tr><th class="c">피험자</th><th class="c">연령</th>{time_heads}</tr></thead>{body}{mean}</table>'

    appendix = ""
    if c["appendix"]:
        appendix = (f'<h2 class="pb">부록 A. 피험자별 피부 수분량 원자료 · 시험 부위 (A.U.)</h2>{raw("test", T)}'
                    f'<h2 class="pb">부록 B. 피험자별 피부 수분량 원자료 · 무도포 대조 부위 (A.U.)</h2>{raw("ctrl", C)}'
                    '<p class="small">각 값은 동일 부위 3회 측정의 평균이다. 피험자 식별 정보는 피험자 번호로 대체하였다.</p>')

    ae = ["홍반 (Erythema)", "부종 (Edema)", "인설생성 (Scaling)", "가려움 (Itching)", "자통 (Stinging)", "작열감 (Burning)", "뻣뻣함 (Tightness)", "따끔거림 (Prickling)"]
    ae_rows = "".join(f'<tr><td>{a}</td><td class="c">0</td><td class="c">0</td><td class="c">0</td></tr>' for a in ae)
    times_txt = ", ".join(times[:-1]) + f", {ph['timepoints']}"
    pb7 = ' class="pb"' if c["break_before_results"] else ""

    html = f"""<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>인체적용시험 최종보고서</title><style>{CSS}</style></head><body>
<div class="cover">
  <div class="inst"><div class="name">다온피부임상센터</div><div class="no">시험 번호 DCR-26-0932<br>보고서 버전 Final 1.0</div></div>
  <div class="ctitle"><div class="kind">인체적용시험 최종보고서</div><h1>{title}</h1>
    <div class="en">Evaluation of the Skin Moisturizing Effect of a Cosmetic Cream</div></div>
  <table class="kv coverinfo">
    <tr><th>시험 번호</th><td>DCR-26-0932</td></tr>
    <tr><th>시험 제품</th><td>{e(ph["product_cell"])}</td></tr>
    <tr><th>의뢰기관</th><td>㈜담결코스메틱 제품개발연구소</td></tr>
    <tr><th>시험기관</th><td>다온피부임상센터 (경기도 성남시 분당구 대왕판교로 000)</td></tr>
    <tr><th>시험책임자</th><td>윤서진 (피부과 전문의)</td></tr>
    <tr><th>시험 기간</th><td>2026-09-01 ~ 2026-09-26</td></tr>
    <tr><th>보고일</th><td>2026-10-15</td></tr>
  </table>
  <div class="issue"><div class="date">2026년 10월 15일</div>
    <div class="head">다온피부임상센터 원장 &nbsp;한 도 윤 <span class="seal">다온피부<br>임상센터<br>장인</span></div>
    <div class="notice">본 보고서는 시험에 사용된 제품과 조건에 한하여 유효하며, 시험기관의 승인 없이 일부만 발췌하여 사용할 수 없습니다.</div></div>
</div>

<h2>시험기관장 확인 및 신뢰성보증 확인</h2>
<p>본 시험은 승인된 시험계획서(DCR-26-0932-P, Ver. 1.1)와 표준작업지침서에 따라 수행되었으며, 본 보고서는 시험 결과를 정확하게 반영하고 있음을 확인합니다.</p>
<p>신뢰성보증 담당자는 시험계획서, 시험 수행(측정 2회 점검), 원자료와 최종보고서를 점검하였으며, 시험 결과에 영향을 주는 위반 사항은 없었습니다.</p>
<table class="sign keep">
  <tr><th>구분</th><th>성명</th><th>소속·직위</th><th>서명</th><th>일자</th></tr>
  <tr><td>시험기관장</td><td>한도윤</td><td>다온피부임상센터 원장</td><td>한도윤</td><td>2026-10-15</td></tr>
  <tr><td>시험책임자</td><td>윤서진</td><td>피부과 전문의, 임상연구부장</td><td>윤서진</td><td>2026-10-14</td></tr>
  <tr><td>신뢰성보증 담당자</td><td>최유나</td><td>신뢰성보증팀 책임연구원</td><td>최유나</td><td>2026-10-14</td></tr>
</table>

<h2>1. 요약</h2>
<div class="box">
<p><b>목적</b> {purpose}</p>
<p><b>방법</b> 건성 피부 성인 여성 {data["n"]}명의 좌·우 전완 내측 중 한쪽에 {how}, 반대쪽은 무도포 대조 부위로 두었다. {", ".join(times)}에 Corneometer® CM 825로 피부 수분량을 측정하였다.</p>
<p><b>결과</b> {e(sum_result)}</p>
<p><b>결론</b> {e(sum_concl)}</p>
</div>

<h2>2. 시험 개요</h2>
<table class="kv keep">
  <tr><th>시험 목적</th><td>{purpose}</td></tr>
  <tr><th>시험 설계</th><td>단일기관, 공개, 피험자 내 대조(무도포 대조 부위) 시험</td></tr>
  <tr><th>시험 근거</th><td>식품의약품안전처 「화장품 표시·광고 실증을 위한 시험방법 가이드라인」(2012) 제1장 피부보습, 「화장품 표시·광고 실증에 관한 규정」</td></tr>
  <tr><th>윤리 심의</th><td>다온피부임상센터 기관생명윤리위원회 승인 (승인 번호 DCR-IRB-2026-071, 2026-08-18). 헬싱키 선언 원칙에 따라 수행</td></tr>
  <tr><th>동의</th><td>모든 피험자가 시험 설명을 듣고 서면 동의서에 자발적으로 서명한 후 참여</td></tr>
</table>
<h3>2.1 시험 제품</h3>
<table class="kv keep">
  <tr><th>제품명</th><td>{e(c["product_display"])}</td></tr>
  <tr><th>처방 번호 / Lot</th><td>{c["formula"]} / {c["lot"]} (제조일 {c["mfg_date"]})</td></tr>
  <tr><th>제형·포장</th><td>{e(c["form"])}</td></tr>
  <tr><th>입고·보관</th><td>2026-08-25 입고, 실온(15~25℃) 차광 보관</td></tr>
  <tr><th>제품 용법·시험 설계</th><td>{design}</td></tr>
</table>

<h2>3. 시험기관 및 시험자</h2>
<table class="keep">
  <tr><th style="width:14%">역할</th><th style="width:10%">성명</th><th style="width:11%">생년월</th><th style="width:22%">학력</th><th>직위·근무년수</th><th style="width:22%">관련 경력·발표</th></tr>
  <tr><td>시험책임자</td><td>윤서진</td><td>1979.03</td><td>의학박사 (피부과학)</td><td>임상연구부장, 9년</td><td>피부과 전문의, 피부 효능 평가 13년, 논문 21편</td></tr>
  <tr><td>시험담당자</td><td>박지후</td><td>1988.11</td><td>이학석사 (화장품과학)</td><td>선임연구원, 7년</td><td>피부 측정 7년, 논문 4편</td></tr>
  <tr><td>시험담당자</td><td>이수아</td><td>1994.06</td><td>이학사 (생명과학)</td><td>연구원, 3년</td><td>증례기록서 관리·측정 3년</td></tr>
  <tr><td>통계 담당</td><td>김태오</td><td>1990.02</td><td>통계학 석사</td><td>책임연구원, 6년</td><td>임상 통계 분석 8년</td></tr>
</table>
<p class="small">시험책임자의 경력 증빙(전문의 자격증, 경력증명서)은 시험기관 문서함에 보관함.</p>

<h2>4. 피험자</h2>
<h3>4.1 선정 기준</h3>
<ol><li>만 20세 이상 59세 이하의 건성 피부 여성으로, 선별 시 전완 내측 피부 수분량이 45 A.U. 미만인 자</li>
<li>시험 내용에 대한 설명을 듣고 자발적으로 동의서에 서명한 자</li><li>피부 질환을 포함한 급·만성 질환이 없는 건강한 자</li><li>시험 기간 동안 추적 관찰이 가능한 자</li></ol>
<h3>4.2 제외 기준</h3>
<ol><li>임신, 수유 중이거나 임신 가능성이 있는 자</li><li>피부 질환 치료를 위해 스테로이드 함유 외용제를 1개월 이상 사용한 자</li>
<li>동일한 시험에 참여한 후 6개월이 지나지 않은 자</li><li>민감성 또는 과민성 피부를 가진 자</li>
<li>시험 부위에 점, 여드름, 홍반, 모세혈관확장 등 이상 소견이 있는 자</li><li>시험 시작 전 3개월 이내 시험 부위에 보습 효능 화장품이나 의약품을 사용한 자</li>
<li>시험 시작 전 6개월 이내 시험 부위에 시술을 받은 자</li><li>그 밖에 시험책임자가 부적합하다고 판단한 자</li></ol>
<h3>4.3 중도 탈락 기준</h3>
<p>시험 부위에 이상반응이 발생한 경우, 과도한 자외선 노출·음주·흡연 등으로 평가가 어려운 경우, 개인 사정으로 추적 관찰이 어려운 경우 시험책임자의 판단으로 중지하고 결과 산정에서 제외한다.</p>
<h3>4.4 피험자 현황</h3>
<table class="keep"><tr><th>선별</th><th>등록</th><th>중도 탈락</th><th>최종 분석</th><th>연령 (평균 ± 표준편차)</th><th>연령 범위</th></tr>
<tr><td class="c">34명</td><td class="c">{data["n"]}명</td><td class="c">0명</td><td class="c">{data["n"]}명</td><td class="c">{data["age_mean"]} ± {data["age_sd"]}세</td><td class="c">{data["age_min"]} ~ {data["age_max"]}세</td></tr></table>
<p class="small">선별 탈락 4명: 전완 내측 피부 수분량 45 A.U. 이상 3명, 시험 부위 이상 소견 1명.</p>

<h2>5. 시험 방법</h2>
<h3>5.1 시험 부위와 도포</h3>
<ul><li>시험 부위: 좌·우 전완 내측(땀이 적고 외부 영향을 덜 받는 부위)에 3 cm × 3 cm 구획을 표시하였다. 시험 부위와 무도포 대조 부위의 좌우 배정은 무작위로 정하였다.</li>
<li>{e(apply_bullet)}</li>
<li>생활 제한: 시험 기간 동안 시험 부위에 다른 제품 사용, 장시간 물 접촉, 사우나, 과도한 음주를 금지하였다.</li></ul>
<h3>5.2 측정</h3>
<ul><li>측정 환경: 항온항습실(22 ± 2℃, 상대습도 40~60%), 직사광선과 공기 이동이 없는 조건. 피험자는 측정 부위를 노출한 채 30분 이상 안정을 취한 후 측정하였다.</li>
<li>측정 장비: Corneometer® CM 825 (Courage + Khazaka electronic GmbH). 단위 A.U.(arbitrary unit).</li>
<li>측정 방법: 동일 부위에서 3회 측정하여 평균값을 분석에 사용하였다.</li>
<li>측정 시점: {times_txt}</li></ul>
<h3>5.3 이상반응 평가</h3>
<p>매 방문 시 문진과 육안 관찰로 홍반, 부종, 인설생성, 가려움, 자통, 작열감, 뻣뻣함, 따끔거림 등 이상반응을 경도·중등도·중증으로 구분하여 개인별 증례기록서에 기록하였다.</p>

<h2>6. 통계 분석</h2>
{stat}

<h2{pb7}>7. 결과</h2>
<h3>7.1 시험 부위 피부 수분량 (A.U., 평균 ± 표준편차, n={data["n"]})</h3>
{table(T)}
<h3>7.2 무도포 대조 부위 피부 수분량 (A.U., 평균 ± 표준편차, n={data["n"]})</h3>
{table(C)}
<h3>7.3 시험 부위와 대조 부위의 변화량 비교 (도포 전 대비 평균 변화량, A.U.)</h3>
{diff}
<p>{e(result_sentence)}</p>
<h3>7.4 이상반응</h3>
<table class="keep"><tr><th>항목</th><th class="c">경도</th><th class="c">중등도</th><th class="c">중증</th></tr>{ae_rows}</table>
<p>시험 기간 동안 이상반응은 관찰되지 않았다.</p>
<h3>7.5 시험 제품 관리</h3>
<p>{handling}</p>

<h2>8. 결론</h2>
<p>{e(concl)}</p>
<p>본 결과는 전완 내측에서 측정한 결과이며 얼굴 부위는 평가하지 않았다. 또한 {cond_limit}</p>

<h2>9. 참고 문헌</h2>
<ol><li>식품의약품안전청. 화장품 표시·광고 실증을 위한 시험방법 가이드라인. 2012.</li>
<li>Berardesca E. EEMCO guidance for the assessment of stratum corneum hydration: electrical methods. Skin Research and Technology 3:126-132, 1997.</li>
<li>Rogiers V. EEMCO guidance for the assessment of transepidermal water loss in cosmetic sciences. Skin Pharmacol Appl Skin Physiol 14:117-128, 2001.</li></ol>
{appendix}
</body></html>"""
    ph["limit_site"] = "본 결과는 전완 내측에서 측정한 결과이며 얼굴 부위는 평가하지 않았다"
    return html, ph, c


CSS = """
* { box-sizing: border-box; }
body { font-family: "Noto Sans CJK KR", sans-serif; font-size: 9.4pt; line-height: 1.55; color: #1b1e24; margin: 0; }
.cover { height: 247mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; }
.inst { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #23395d; padding-bottom: 8px; }
.inst .name { font-size: 13pt; font-weight: 700; color: #23395d; }
.inst .no { font-size: 9pt; color: #555; text-align: right; }
.ctitle { text-align: center; margin-top: 30mm; }
.ctitle .kind { font-size: 13pt; letter-spacing: 6px; color: #23395d; font-weight: 700; }
.ctitle h1 { font-size: 20pt; margin: 14px 0 6px; line-height: 1.35; }
.ctitle .en { font-size: 10pt; color: #555; }
table { width: 100%; border-collapse: collapse; margin: 5px 0 5px; }
tr { page-break-inside: avoid; }
th, td { border: 1px solid #c5ccd6; padding: 3px 6px; text-align: left; vertical-align: top; }
th { background: #e8edf4; color: #1b2a44; font-weight: 700; }
table.kv th { width: 20%; background: #f2f5f9; }
table.keep { break-inside: avoid; }
table.tight td, table.tight th { font-size: 8.4pt; padding: 3px 4px; }
.coverinfo { width: 78%; margin: 0 auto; }
.issue { text-align: center; }
.issue .date { font-size: 11pt; margin-bottom: 6px; }
.issue .head { font-size: 13pt; font-weight: 700; display: inline-flex; align-items: center; gap: 14px; }
.seal { width: 54px; height: 54px; border: 2.5px solid #c0392b; border-radius: 50%; color: #c0392b; font-family: "Noto Serif CJK KR", serif; font-size: 8.5pt; line-height: 1.15; display: flex; align-items: center; justify-content: center; text-align: center; font-weight: 700; }
.notice { font-size: 8pt; color: #666; text-align: center; margin-top: 8px; }
h2 { font-size: 12pt; color: #1b2a44; border-bottom: 1.5px solid #23395d; padding-bottom: 3px; margin: 16px 0 7px; break-after: avoid; page-break-after: avoid; }
h3 { font-size: 10pt; color: #23395d; margin: 10px 0 4px; break-after: avoid; page-break-after: avoid; }
p { margin: 3px 0 5px; }
ol, ul { margin: 3px 0 5px; padding-left: 18px; }
li { margin: 1.5px 0; }
.r { text-align: right; white-space: nowrap; }
.c { text-align: center; white-space: nowrap; }
.box { border: 1px solid #c5ccd6; background: #f6f8fb; padding: 7px 12px; }
.small { font-size: 8.2pt; color: #555; }
.raw td, .raw th { font-size: 8.3pt; padding: 1.5px 5px; }
tr.total td { font-weight: 700; background: #f2f5f9; }
.sign td { height: 30px; text-align: center; vertical-align: middle; font-family: "Noto Serif CJK KR", serif; }
.sign th { text-align: center; }
.pb { page-break-before: always; }
"""
