"""로컬 OCR 텍스트의 선정 문자열만 검사합니다. 전체 정확도 측정이 아닙니다."""
import argparse
import json
from pathlib import Path
import re


def check_text(text, checkpoints):
    # 줄 사이 숫자가 합쳐지지 않도록 행 구분을 유지하고 행 안의 공백만 제거합니다.
    normalized = re.sub(r"[^\S\r\n]", "", text)
    results = []
    for checkpoint in checkpoints:
        # 12시간 안의 2시간, 다른 숫자의 일부를 일치로 세지 않습니다.
        pattern = r"(?<![0-9.])" + re.escape(checkpoint["text"]) + r"(?![0-9.])"
        count = len(re.findall(pattern, normalized))
        results.append({
            **checkpoint, "occurrences": count,
            "present": count >= checkpoint["minimum_occurrences"],
        })
    return {
        "metric": "selected_string_presence_not_ocr_accuracy",
        "passed": sum(item["present"] for item in results),
        "total": len(results),
        "checks": results,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("text_file", type=Path, help="로컬 OCR 결과의 UTF-8 텍스트 파일")
    args = parser.parse_args()
    spec = json.loads(Path(__file__).with_name("checkpoints.json").read_text(encoding="utf-8"))
    result = check_text(args.text_file.read_text(encoding="utf-8"), spec["checkpoints"])
    print(json.dumps(result, ensure_ascii=False, indent=2))
