"""정답 데이터 자체 검증. 생성 코드와 별개로 PDF를 다시 읽어 확인한다.
실행: python3 generator/verify_cases.py  (evals/dev/evidence 폴더에서)"""
import json
import re
import subprocess
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent.parent
VALID = {"supported", "partial", "mismatch", "insufficient", "needs_review", "error", None}
CHECKS = ["product_identity", "usage_conditions", "measurement_time", "endpoint"]
norm = lambda s: re.sub(r"\s+", "", s or "")
fails = []


def ok(cond, msg):
    if not cond:
        fails.append(msg)


def page_text(pdf, p, layout=True):
    args = ["pdftotext", "-f", str(p), "-l", str(p)] + (["-layout"] if layout else []) + [str(pdf), "-"]
    return subprocess.run(args, capture_output=True, text=True).stdout


def pypdf_text(pdf, p):
    return PdfReader(str(pdf)).pages[p - 1].extract_text() or ""


n_quotes = 0
for exp_path in sorted((ROOT / "cases").glob("*/expected.json")):
    e = json.loads(exp_path.read_text(encoding="utf-8"))
    cid = e["case_id"]
    folder = exp_path.parent
    ok(e["expected_status"]["value"] in VALID, f"{cid}: 종합 상태값 오류")
    if "document_ids" in e["request"]:
        ok(e["request"]["checks"] == CHECKS, f"{cid}: checks 코드 불일치")
        ok(e["request"]["document_ids"] == [d["document_id"] for d in e["documents"]], f"{cid}: document_ids 불일치")
    else:
        ok(len(e["request"]["evidence_file_ids"]) == len(e["documents"]), f"{cid}: 파일 참조 개수 불일치")
    for c in e["expected_comparisons"]:
        ok(c["status"] in VALID - {None, "partial", "error"}, f"{cid}: 항목 상태값 오류 {c['status']}")
        ok(c["field"] in CHECKS, f"{cid}: field 오류 {c['field']}")
        ok(bool(c["reason"]), f"{cid}: reason 없음")
        if c["status"] in ("supported", "mismatch"):
            ok(len(c["citations"]) > 0, f"{cid}/{c['field']}: 확정 판정인데 인용 없음")
    if cid.startswith("case-12"):
        r = subprocess.run(["pdfinfo", str(folder / "report.pdf")], capture_output=True, text=True)
        ok(r.returncode != 0, f"{cid}: 손상 파일이 열림")
        continue
    if not e["documents"]:
        continue
    pdf = folder / e["documents"][0]["file"]
    npages = len(PdfReader(str(pdf)).pages)
    ok(npages == e["documents"][0]["pages"], f"{cid}: 페이지 수 불일치")
    cites = [c2 for c in e["expected_comparisons"] for c2 in c["citations"]]
    cites += [v for v in e["expected_extraction"].values() if v.get("page")]
    for q in cites:
        n_quotes += 1
        p = q["page"]
        ok(1 <= p <= npages, f"{cid}: 페이지 범위 밖 {p}")
        ok(q["document_id"] == e["documents"][0]["document_id"], f"{cid}: 인용 document_id 오류")
        ok(norm(q["quote"]) in norm(page_text(pdf, p)), f"{cid}: p{p} 인용 없음(layout) {q['quote']}")
        ok(norm(q["quote"]) in norm(page_text(pdf, p, layout=False)) or norm(q["quote"]) in norm(pypdf_text(pdf, p)),
           f"{cid}: p{p} 다른 추출기로 인용 확인 실패 {q['quote']}")
        ok(p not in e["documents"][0]["image_pages"], f"{cid}: 이미지 페이지를 인용함 p{p}")
    for p in e["documents"][0]["image_pages"]:
        ok(norm(page_text(pdf, p)) == "", f"{cid}: 이미지 페이지 p{p}에서 텍스트가 추출됨")
    full = norm("".join(page_text(pdf, p) for p in range(1, npages + 1)))
    if cid.startswith("case-08"):
        ok("120시간후36.2" not in full and "36.2±3.8" not in full, f"{cid}: 결과 수치가 텍스트로 남음")
    if cid.startswith("case-10"):
        ok("120시간후36.2" not in full and "120시간후" in full, f"{cid}: 120시간 행이 텍스트로 구분되어 있음")
    if cid.startswith("case-05"):
        ok("+13.0%" not in full and "13.0%" not in full, f"{cid}: 변화율이 남아 있음")
    if cid.startswith("case-07"):
        ok("p<0.001" not in full and "p값" not in full, f"{cid}: p값이 남아 있음")
    if cid.startswith("case-04"):
        ok("72시간" not in full and "120시간후(" not in full, f"{cid}: 48시간 이후 측정이 남아 있음")

print(f"인용 {n_quotes}건 확인")
print("실패 없음" if not fails else "\n".join(fails))
