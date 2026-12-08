"""증빙 대조 개발용 합성 사례(case-01~12)의 PDF와 expected.json을 만든다.
실행: python3 generator/make_cases.py  (evals/dev/evidence 폴더에서)
필요: Python 3, numpy, scipy, pypdf, Pillow, playwright(Python), Chrome, poppler-utils(pdftotext, pdftoppm), Noto Sans CJK KR 폰트"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image
from pypdf import PdfReader, PdfWriter

sys.path.insert(0, str(Path(__file__).parent))
import simdata  # noqa: E402
import trial_report  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CASES = ROOT / "cases"
DATA_VERSION = "dev-0.1"
CHROME = shutil.which("google-chrome") or shutil.which("chromium")
FOOTER_LABEL = "다온피부임상센터 · 인체적용시험 최종보고서 DCR-26-0932 · 합성 테스트 자료 (가상 기관·제품)"

PRODUCT = {"name": "담결 세라 장벽 크림", "functional_status": "general", "functional_types": []}
CHECKS = ["product_identity", "usage_conditions", "measurement_time", "endpoint"]
CLAIM = "1회 사용으로 120시간 보습 지속"
CLAIM_VALUES = {"product_identity": "담결 세라 장벽 크림", "usage_conditions": "1회 사용",
                "measurement_time": "120시간", "endpoint": "보습 지속 (피부 수분량의 유의한 증가)"}

S, M, I, R = "supported", "mismatch", "insufficient", "needs_review"

CASE_DEFS = [
    dict(id="case-01-normal", desc="정상 보고서. 광고 주장의 제품·사용 조건·시점·지표를 모두 뒷받침한다.",
         changed="없음 (기준 사례)", cfg={}, status={c: S for c in CHECKS}, overall=S),
    dict(id="case-02-product-mismatch", desc="다른 제품(로션, 다른 처방 번호)을 시험한 보고서.",
         changed="시험 제품: 담결 세라 장벽 크림 → 담결 세라 장벽 로션 (처방 F-2026-0388-R1)",
         cfg=dict(short_name="담결 세라 장벽 로션", product_display="담결 세라 장벽 로션", formula="F-2026-0388-R1",
                  lot="L260803", mfg_date="2026-08-03", form="백색 O/W 로션, 150ml 펌프 용기 (시험용 무표시 용기로 재충전)"),
         status={"product_identity": M, "usage_conditions": S, "measurement_time": S, "endpoint": S}, overall=None, proposal=M),
    dict(id="case-03-usage-mismatch", desc="1회 사용 주장인데 시험은 1일 2회, 5일간 반복 도포했다.",
         changed="도포: 1회 → 1일 2회(아침·저녁) 5일간", cfg=dict(usage="twice_daily"),
         status={"product_identity": S, "usage_conditions": M, "measurement_time": S, "endpoint": S}, overall=None, proposal=M),
    dict(id="case-04-time-insufficient", desc="48시간까지만 측정해 120시간 주장을 확인할 수 없다.",
         changed="측정 시점: 120시간까지 → 48시간까지", cfg=dict(n_times=4),
         status={"product_identity": S, "usage_conditions": S, "measurement_time": I, "endpoint": S}, overall=None, proposal="partial"),
    dict(id="case-05-unit-percent-missing", desc="광고는 % 증가를 주장하지만 보고서에는 A.U. 평균값만 있고 변화율이 없다.",
         changed="결과 표와 문장에서 변화율(%) 삭제. 광고 문구를 수치 주장으로 변경",
         claim="1회 사용 120시간 후 피부 수분량 13% 증가",
         claim_values={"endpoint": "피부 수분량 13% 증가 (120시간 후)"}, cfg=dict(show_pct=False),
         status={"product_identity": S, "usage_conditions": S, "measurement_time": S, "endpoint": I}, overall=None, proposal="partial"),
    dict(id="case-06-not-significant", desc="120시간 후 수분량이 도포 전과 유의한 차이가 없다고 명시했다.",
         changed="데이터: 96시간까지 유의, 120시간 비유의", cfg={}, profile="fade",
         status={"product_identity": S, "usage_conditions": S, "measurement_time": S, "endpoint": M}, overall=None, proposal=M),
    dict(id="case-07-significance-missing", desc="p값과 유의성 서술이 없고 기술통계만 있다.",
         changed="통계 검정 결과(p값, 유의성 문장) 삭제", cfg=dict(show_p=False),
         status={"product_identity": S, "usage_conditions": S, "measurement_time": S, "endpoint": I}, overall=None, proposal="partial"),
    dict(id="case-08-image-results", desc="결과·결론·부록 페이지가 스캔 이미지라 텍스트로 수치를 읽을 수 없다.",
         changed="7장 이후 페이지를 이미지로 변환, 요약에서 결과 수치 삭제",
         cfg=dict(text_results=False, break_before_results=True), image_from="7. 결과",
         status={"product_identity": S, "usage_conditions": S, "measurement_time": R, "endpoint": R}, overall=None, proposal=R),
    dict(id="case-09-product-alias", desc="제품명 표기만 다르다(띄어쓰기, 용량 표기). 처방 번호·Lot는 정상 사례와 같다.",
         changed="제품명 표기: 담결 세라 장벽 크림 → 담결 세라 장벽크림 60mL",
         cfg=dict(short_name="담결 세라 장벽크림", product_display="담결 세라 장벽크림 60mL"),
         status={c: S for c in CHECKS}, overall=S),
    dict(id="case-10-ambiguous-table", desc="결과 표의 96·120시간 열 제목이 병합되어 120시간 값이 어느 칸인지 명시되지 않는다.",
         changed="결과 표를 가로형으로 바꾸고 96·120시간 열 제목 병합. 요약·결론 수치와 부록 삭제",
         cfg=dict(merge_96_120=True, text_results=False, appendix=False),
         status={"product_identity": S, "usage_conditions": S, "measurement_time": R, "endpoint": R}, overall=None, proposal=R),
]


def norm(s):
    return re.sub(r"\s+", "", s)


def page_texts(pdf):
    n = len(PdfReader(str(pdf)).pages)
    out = []
    for i in range(1, n + 1):
        t = subprocess.run(["pdftotext", "-f", str(i), "-l", str(i), "-layout", str(pdf), "-"], capture_output=True, text=True).stdout
        out.append(t)
    return out


def find_page(pages, quote, after=1):
    for i, t in enumerate(pages, 1):
        if i >= after and norm(quote) in norm(t):
            return i
    return None


def render(html, out_pdf):
    tmp = out_pdf.with_suffix(".html")
    tmp.write_text(html, encoding="utf-8")
    from playwright.sync_api import sync_playwright
    footer = ('<div style="width:100%;font-size:7.3pt;color:#6b716c;font-family:\'Noto Sans CJK KR\';padding:0 16mm;'
              f'display:flex;justify-content:space-between;"><span>{FOOTER_LABEL}</span>'
              '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>')
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        pg = b.new_page()
        pg.goto(tmp.resolve().as_uri())
        pg.pdf(path=str(out_pdf), format="A4", print_background=True, display_header_footer=True,
               header_template="<div></div>", footer_template=footer,
               margin={"top": "15mm", "bottom": "18mm", "left": "16mm", "right": "16mm"})
        b.close()
    tmp.unlink()


def rasterize_from(pdf, first_page):
    """first_page부터 끝까지를 이미지 페이지로 바꾼다 (스캔본 흉내)."""
    work = pdf.parent / "_img"
    work.mkdir(exist_ok=True)
    subprocess.run(["pdftoppm", "-r", "110", "-gray", "-f", str(first_page), "-png", str(pdf), str(work / "p")], check=True)
    imgs = [Image.open(p).convert("L") for p in sorted(work.glob("p-*.png"))]
    img_pdf = work / "img.pdf"
    imgs[0].save(img_pdf, "PDF", resolution=110, save_all=True, append_images=imgs[1:])
    w = PdfWriter()
    src = PdfReader(str(pdf))
    for i in range(first_page - 1):
        w.add_page(src.pages[i])
    for pg in PdfReader(str(img_pdf)).pages:
        pg.scale_to(595.28, 841.89)
        w.add_page(pg)
    out = pdf.with_name("tmp.pdf")
    with open(out, "wb") as f:
        w.write(f)
    out.replace(pdf)
    shutil.rmtree(work)


def cite(doc, pages, quote, after=1):
    p = find_page(pages, quote, after)
    assert p, f"인용을 찾지 못함: {quote}"
    return {"document_id": doc, "page": p, "quote": quote}


def make_case(d, datasets):
    folder = CASES / d["id"]
    folder.mkdir(parents=True, exist_ok=True)
    data = datasets[d.get("profile", "normal")]
    html, ph, c = trial_report.build(d["cfg"], data)
    pdf = folder / "report.pdf"
    render(html, pdf)
    image_pages = []
    if d.get("image_from"):
        pages = page_texts(pdf)
        first = next(i for i, t in enumerate(pages, 1) if d["image_from"] in t and i > 3)
        rasterize_from(pdf, first)
        image_pages = list(range(first, len(PdfReader(str(pdf)).pages) + 1))
    pages = page_texts(pdf)
    doc = f"doc-{d['id'][:7]}"
    nt = c["n_times"]
    T = data["test"][:nt]
    tl = T[-1]
    text_results = not image_pages and not c["merge_96_120"]
    results_start = find_page(pages, "7. 결과") or 1

    # 추출 정답
    ex = {}
    pc = cite(doc, pages, ph["product_cell"])
    ex["product_name"] = {"value": c["product_display"], **pc}
    ex["formula_number"] = {"value": c["formula"], **pc}
    ex["lot"] = {"value": c["lot"], **pc}
    ex["issuer"] = {"value": "다온피부임상센터 원장", **cite(doc, pages, "다온피부임상센터 원장")}
    ex["subjects_analyzed"] = {"value": data["n"], **cite(doc, pages, f"건성 피부 성인 여성 {data['n']}명")}
    ex["application"] = {"value": "1회 도포" if c["usage"] == "single" else "1일 2회, 5일간 반복 도포", **cite(doc, pages, ph["usage"])}
    ex["measurement_site"] = {"value": "전완 내측", **cite(doc, pages, "좌·우 전완 내측(땀이 적고 외부 영향을 덜 받는 부위)")}
    ex["instrument"] = {"value": "Corneometer CM 825", **cite(doc, pages, "Corneometer® CM 825 (Courage + Khazaka electronic GmbH)")}
    ex["last_timepoint"] = {"value": tl["time"], **cite(doc, pages, ph["timepoints"])}
    row = f'{tl["time"]} {tl["mean"]} ± {tl["sd"]}' + (f' {tl["change"]}' if c["show_pct"] else "") + (f' {tl["p"]}' if c["show_p"] else "")
    if text_results:
        rc = cite(doc, pages, row, results_start)
        ex["value_at_last_timepoint"] = {"value": f'{tl["mean"]} ± {tl["sd"]} A.U.', **rc}
        ex["change_at_last_timepoint"] = {"value": tl["change"], **rc} if c["show_pct"] else {"value": None, "reason": "보고서에 변화율(%)이 기재되어 있지 않음"}
        ex["p_at_last_timepoint"] = {"value": tl["p"], **rc} if c["show_p"] else {"value": None, "reason": "보고서에 p값이나 유의성 서술이 없음"}
    else:
        why = "결과 페이지가 이미지라 텍스트로 확인할 수 없음 (OCR 필요)" if image_pages else "결과 표의 96·120시간 열 제목이 병합되어 값의 시점을 특정할 수 없음"
        for k in ["value_at_last_timepoint", "change_at_last_timepoint", "p_at_last_timepoint"]:
            ex[k] = {"value": None, "reason": why}

    # 항목별 대조 정답
    claim_values = dict(CLAIM_VALUES, **d.get("claim_values", {}))
    st = d["status"]
    comps = []
    other = " 단, 시험 대상이 광고 제품과 다르므로 product_identity 결과를 함께 봐야 함." if st["product_identity"] == M else ""
    # product_identity
    reason = {S: "시험 제품명이 광고 제품과 같다.", M: f'시험 제품이 "{c["product_display"]}"(처방 번호 {c["formula"]})로 광고 제품과 다르다.'}[st["product_identity"]]
    if d["id"] == "case-09-product-alias":
        reason = "제품명 표기가 띄어쓰기와 용량 표기만 다르고 같은 제품이다. 처방 번호와 Lot도 정상 사례(case-01)와 같다."
    comps.append(dict(field="product_identity", claim_value=claim_values["product_identity"],
                      evidence_value=f'{c["product_display"]} (처방 번호 {c["formula"]}, Lot {c["lot"]})',
                      status=st["product_identity"], citations=[pc], reason=reason))
    # usage_conditions
    reason = {S: "시험에서 시험 제품을 1회 도포하고 이후 추가 도포하지 않았다." + other,
              M: "광고는 1회 사용을 주장하지만 시험은 1일 2회, 5일간 반복 도포 조건이다."}[st["usage_conditions"]]
    comps.append(dict(field="usage_conditions", claim_value=claim_values["usage_conditions"], evidence_value=ex["application"]["value"],
                      status=st["usage_conditions"], citations=[cite(doc, pages, ph["usage"])], reason=reason))
    # measurement_time
    mt_cites = [cite(doc, pages, ph["timepoints"])]
    if text_results:
        mt_cites.append(cite(doc, pages, row, results_start))
    reason = {S: f'{tl["time"]} 측정값이 보고서에 있다.' + other,
              I: f'측정이 {tl["time"]}까지만 이루어져 120시간 시점 결과가 없다. 48시간 결과만으로 120시간 주장이 거짓이라고 판단하지 않는다.',
              R: ("시험 방법에 120시간 측정이 명시되어 있으나 결과 페이지가 이미지라 측정값을 텍스트로 확인할 수 없다." if image_pages
                  else "결과 표의 96·120시간 열 제목이 하나로 병합되어 120시간 값이 어느 칸인지 원문에 명시되지 않았다.")}[st["measurement_time"]]
    comps.append(dict(field="measurement_time", claim_value=claim_values["measurement_time"],
                      evidence_value=tl["time"].replace(" 후", "") if st["measurement_time"] != R else None,
                      status=st["measurement_time"], citations=mt_cites, reason=reason))
    # endpoint
    ep = st["endpoint"]
    if ep == S:
        ev = f'피부 수분량 {tl["mean"]} ± {tl["sd"]} A.U. ({tl["time"]}), 도포 전 대비 {tl["change"]}, p{tl["p"] if tl["p"].startswith("<") else "=" + tl["p"]}'
        reason = f'측정 지표가 피부 수분량(Corneometer)이고, 측정한 마지막 시점({tl["time"]})에서 도포 전보다 유의하게 높다.'
        if nt < 7:
            reason += " 이 판정은 측정된 시점까지의 결과이며 120시간 확인 여부는 measurement_time에서 다룬다."
        reason += other
        ep_cites = [cite(doc, pages, row, results_start), cite(doc, pages, ph["result_sentence"], results_start)]
    elif ep == M:
        ev = f'피부 수분량 {tl["mean"]} ± {tl["sd"]} A.U. ({tl["time"]}), p={tl["p"]} (유의하지 않음)'
        reason = "보고서가 120시간 후 수분량이 도포 전과 유의한 차이가 없다고 명시해, 120시간 보습 지속 주장과 반대된다."
        ep_cites = [cite(doc, pages, row, results_start), cite(doc, pages, ph["result_sentence"], results_start)]
    elif ep == I and not c["show_pct"]:
        ev = f'피부 수분량 {T[0]["mean"]} → {tl["mean"]} A.U. ({tl["time"]}), 변화율 미기재'
        reason = ("광고는 13% 증가를 주장하지만 보고서에는 A.U. 평균값만 있고 변화율이 없다. 평균값으로 계산할 수는 있으나 "
                  "원문에 없는 수치를 만들어 확정하지 않는다.")
        ep_cites = [cite(doc, pages, row, results_start)]
    elif ep == I:
        ev = f'피부 수분량 {tl["mean"]} ± {tl["sd"]} A.U. ({tl["time"]}), 유의성 미기재'
        reason = "보고서에 p값이나 통계적 유의성 서술이 없어 효과가 유의한지 확인할 수 없다."
        ep_cites = [cite(doc, pages, row, results_start)]
    else:
        ev = None
        reason = ("결과 페이지가 이미지라 수치와 유의성을 텍스트로 확인할 수 없다. OCR 또는 사람 확인이 필요하다." if image_pages
                  else "병합된 열 제목 때문에 120시간 수치와 p값을 특정할 수 없다. 사람 확인이 필요하다.")
        ep_cites = []
    comps.append(dict(field="endpoint", claim_value=claim_values["endpoint"], evidence_value=ev, status=ep, citations=ep_cites, reason=reason))

    missing = []
    if st["measurement_time"] == I:
        missing.append("광고 제품을 1회 사용한 뒤 120시간 시점에 측정한 피부 수분량 결과")
    if ep == I and not c["show_pct"]:
        missing.append("120시간 후 피부 수분량 변화율(%)이 기재된 결과")
    if ep == I and not c["show_p"]:
        missing.append("120시간 후 결과의 통계적 유의성(p값)")
    if st["product_identity"] == M:
        missing.append("광고 제품(담결 세라 장벽 크림)으로 수행한 시험보고서")
    if st["usage_conditions"] == M:
        missing.append("1회 사용 조건으로 수행한 시험 결과")
    if R in st.values():
        missing.append("결과 페이지의 판독 가능한 원문 또는 사람 확인" if image_pages else "시점별 값이 구분된 결과표 또는 사람 확인")

    exp = {
        "case_id": d["id"], "data_version": DATA_VERSION, "synthetic": True,
        "description": d["desc"], "changed_condition": d["changed"],
        "request": {"schema_version": "0.1", "request_id": f"dev-{d['id'][:7]}", "claim_id": "claim-001",
                    "claim_text": d.get("claim", CLAIM), "product": PRODUCT, "required_evidence_types": ["study_report"],
                    "checks": CHECKS, "document_ids": [doc]},
        "documents": [{"document_id": doc, "file": "report.pdf", "pages": len(pages), "image_pages": image_pages}],
        "expected_extraction": ex,
        "expected_comparisons": comps,
        "expected_status": {"value": d["overall"], "proposal": d.get("proposal"),
                            "note": None if d["overall"] else "항목별 결과를 종합하는 규칙이 A와 합의되지 않아 확정하지 않음. proposal은 제안값"},
        "missing_information": missing,
        "review": {"cross_checked_by": None, "note": "A 교차 검토 전"},
    }
    (folder / "expected.json").write_text(json.dumps(exp, ensure_ascii=False, indent=2), encoding="utf-8")
    return exp


def special_cases():
    out = []
    # 11: 제출 자료 없음
    f = CASES / "case-11-no-documents"
    f.mkdir(parents=True, exist_ok=True)
    exp = {"case_id": f.name, "data_version": DATA_VERSION, "synthetic": True,
           "description": "증빙 자료가 제출되지 않았다.", "changed_condition": "document_ids 비어 있음",
           "request": {"schema_version": "0.1", "request_id": "dev-case-11", "claim_id": "claim-001", "claim_text": CLAIM,
                       "product": PRODUCT, "required_evidence_types": ["study_report"], "checks": CHECKS, "document_ids": []},
           "documents": [], "expected_extraction": {}, "expected_comparisons": [],
           "expected_status": {"value": I, "proposal": None, "note": "src/shared/contracts/evidence-response.example.json과 같은 형태"},
           "missing_information": ["광고 제품과 사용 조건 및 120시간 측정 결과를 확인할 시험보고서"],
           "review": {"cross_checked_by": None, "note": "A 교차 검토 전"}}
    (f / "expected.json").write_text(json.dumps(exp, ensure_ascii=False, indent=2), encoding="utf-8")
    out.append(exp)
    # 12: 손상 파일
    f = CASES / "case-12-corrupted"
    f.mkdir(parents=True, exist_ok=True)
    good = (CASES / "case-01-normal" / "report.pdf").read_bytes()
    (f / "report.pdf").write_bytes(good[:4096] + b"\x00" * 512)  # 앞부분만 남긴 손상 PDF
    exp = {"case_id": f.name, "data_version": DATA_VERSION, "synthetic": True,
           "description": "PDF 파일이 손상되어 열 수 없다.", "changed_condition": "정상 보고서의 앞 4096바이트만 남기고 잘라냄",
           "request": {"schema_version": "0.1", "request_id": "dev-case-12", "claim_id": "claim-001", "claim_text": CLAIM,
                       "product": PRODUCT, "required_evidence_types": ["study_report"], "checks": CHECKS, "document_ids": ["doc-case-12"]},
           "documents": [{"document_id": "doc-case-12", "file": "report.pdf", "pages": None, "image_pages": []}],
           "expected_extraction": {}, "expected_comparisons": [],
           "expected_status": {"value": "error", "proposal": None, "note": "파일 처리 실패는 자료 부족(insufficient)으로 바꾸지 않음"},
           "expected_errors": [{"document_id": "doc-case-12", "kind": "file_parse_failed"}],
           "missing_information": [], "review": {"cross_checked_by": None, "note": "A 교차 검토 전"}}
    (f / "expected.json").write_text(json.dumps(exp, ensure_ascii=False, indent=2), encoding="utf-8")
    out.append(exp)
    return out


def main():
    datasets = {p: simdata.generate(p) for p in ["normal", "fade"]}
    (ROOT / "generator" / "simdata-output.json").write_text(json.dumps(datasets, ensure_ascii=False, indent=1), encoding="utf-8")
    exps = [make_case(d, datasets) for d in CASE_DEFS] + special_cases()
    # Case 13 is an independently authored narrative fixture.
    exps.append(json.loads((ROOT / "cases/case-13-narrative-report/expected.json").read_text(encoding="utf-8")))
    manifest = {"data_version": DATA_VERSION, "synthetic": True,
                "seeds": {k: v["seed"] for k, v in datasets.items()},
                "cases": [{"case_id": e["case_id"], "description": e["description"], "changed_condition": e["changed_condition"],
                           "expected_status": e["expected_status"]["value"], "proposal": e["expected_status"].get("proposal"),
                           "check_statuses": {c["field"]: c["status"] for c in e["expected_comparisons"]}} for e in exps]}
    (ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    for m in manifest["cases"]:
        print(m["case_id"], m["expected_status"], m["proposal"], m["check_statuses"])


if __name__ == "__main__":
    main()
