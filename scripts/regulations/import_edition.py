"""Build a reviewable public edition from a locally downloaded HTML/PDF and a selection manifest."""
import argparse
import hashlib
import json
import re
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1
        if tag in ("p", "div", "br", "li", "tr"):
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden -= 1
        if tag in ("p", "div", "li", "tr"):
            self.parts.append(" ")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def build(path, manifest):
    url = urlparse(manifest["url"])
    if url.scheme != "https" or not (url.hostname or "").endswith(".go.kr"):
        raise ValueError("공식 HTTPS 원문 URL이 필요합니다.")
    is_pdf = path.suffix.lower() == ".pdf"
    if is_pdf:
        text = subprocess.check_output(["pdftotext", "-layout", str(path.resolve()), "-"]).decode()
        pages = text.split("\f")
        if pages[-1] == "":
            pages.pop()
    else:
        parser = VisibleText()
        parser.feed(path.read_text(encoding="utf-8"))
        pages = ["".join(parser.parts)]
    pages = [re.sub(r"\s+", " ", p).strip() for p in pages]
    edition = {k: manifest[k] for k in ("id", "title", "url", "effectiveFrom", "effectiveTo")}
    edition["sourceSha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    edition["units"] = []
    for selection in manifest["units"]:
        page = selection["page"]
        if is_pdf and (type(page) is not int or not 1 <= page <= len(pages)):
            raise ValueError("PDF 물리 페이지 범위를 확인하세요.")
        source = pages[page - 1 if is_pdf else 0]
        start, end = selection["start"], selection["end"]
        if source.count(start) != 1:
            raise ValueError("시작 위치가 누락되거나 모호합니다.")
        first = source.index(start)
        last = source.index(end, first) + len(end)
        edition["units"].append({**{k: selection[k] for k in ("section", "page", "terms", "productTypes", "functionalTypes")},
                                 "text": source[first:last]})
    return edition


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("original", type=Path)
    cli.add_argument("manifest", type=Path)
    args = cli.parse_args()
    print(json.dumps(build(args.original, json.loads(args.manifest.read_text())), ensure_ascii=False, indent=2))
