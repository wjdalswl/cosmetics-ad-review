# 실제 광고 시안 OCR 개발 시험

2026-12-09 사용자가 제공한 [광고 PNG](https://image.aestura.com/upload/editor/63b8c9d6-1f0a-44ab-97d3-6110050e839a.png) 한 장으로 로컬 OCR의 누락·오독을 확인했습니다. **제품의 Google Cloud Vision OCR 성능 시험은 아닙니다.** Google API 인증 설정 전이며 해당 서비스의 실제 응답은 아직 받지 않았습니다.

## 자료와 기준

- 원본: 860×9,898px, 5,082,441바이트. 다운로드한 바이트의 SHA-256은 `02369e7ae2c6932f2b267755ce6153c59b8a874f0bd13304526762552720e34e`입니다.
- 원본과 전체 OCR 결과는 Git에 포함하지 않습니다. 재현 시 원본 URL에서 받은 파일의 해시를 먼저 대조합니다.
- OCR 결과를 보기 전에 원본을 눈으로 확인하여 [12개 수치·기호와 문맥 점검 항목](checkpoints.json)을 정했고, 별도 원본 대조로 기준을 다시 확인했습니다.
- `check_text.py`는 행 안의 공백만 제외한 문자열과 인접 숫자 경계를 검사합니다. 예를 들어 `12시간`에 있는 `2시간`은 성공으로 세지 않으며, `2배*`는 최소 두 번 있어야 합니다. 붙어 버린 두 시험 날짜도 정상 날짜로 세지 않습니다.
- 이는 **선정 문자열 포함 여부**입니다. 전체 글자 정확도, 누락률, 각주 연결 정확도, 다른 시안에서의 성능을 뜻하지 않습니다. 개발에 사용한 자료이므로 미사용 평가용 골든셋으로 재사용하지 않습니다.

## 실행 결과

| 실행 방식 | 선정 문자열 | 시간 | 원본 대조에서 확인한 문제 |
| --- | --- | --- | --- |
| Apple Vision, 긴 원본 한 번 | 4/12 | 0.998초 | 큰 누락과 수치 오독. 반환 17구간만으로 완료 판단 불가 |
| Apple Vision, 높이 1,800px·겹침 200px로 7회 | 12/12 | 2.591초 | 주요 숫자·그래프 라벨·시험 각주가 보존됨. 작은 영문 오독·서로 다르게 인식된 중복은 남음 |
| Tesseract `--psm 3` | 12/12 | 3.919초 | 숫자는 있지만 그래프의 겉보습/속보습 라벨 누락, 작은 각주 오독 |
| Tesseract `--psm 11` | 10/12 | 5.680초 | 그래프 라벨은 회복. 시험 날짜가 이어 붙고 각주 오독이 남음 |

`242%`는 겉보습 1층, `356%`는 속보습 10층과 연결되어야 합니다. Tesseract의 일반 문서 모드는 숫자를 읽으면서 이 라벨들을 놓쳤습니다. 두 Tesseract 실행 모두 본문 `2배*`는 읽었지만 하단의 사용 전 대비 조건과 손상장벽 수치 일부를 잘못 읽었습니다. **숫자 문자열만 모두 검출되어도 광고 검토용 원문이 완성되었다고 볼 수 없습니다.**

Vision 타일 실행은 185관측에서 같은 위치·같은 문자열의 중복 11개를 제거하여 174구간을 남겼습니다. 이미지 바깥으로 나온 10개 좌표는 출력에서 이미지 영역과 교차시켰으며 원시 좌표도 별도 파일에 보존했습니다. 공백만 다른 동일 문구와 영역 겹침으로 중복을 제거하므로, 문자열 자체가 다르게 인식된 중복은 남을 수 있습니다. 좌표순 정렬은 본문·각주의 의미 연결이 아닙니다.

시간은 이 기기에서 한 번 실행한 참고값입니다. Vision은 같은 프로세스에서 전체→타일 순서로 실행했고 컴파일·파일 기록 시간을 제외했습니다. Tesseract는 프로세스 시작과 txt/tsv 기록을 포함했습니다. 동일 조건의 속도 벤치마크로 비교하지 않습니다. 신뢰도 점수도 실제 인식 정확도로 사용하지 않습니다.

## 재현

macOS 26.3.1(a), 빌드 25D771280a에서 Vision revision 3, accurate, `ko-KR/en-US`, 언어 교정 끔, 최소 글자 높이 0으로 실행했습니다. 원본을 수정·확대하지 않고 타일만 나눴습니다. [Apple 공식 문서](https://developer.apple.com/documentation/vision/recognizing-text-in-images)에 따라 로컬 Vision API로 인식합니다.

```sh
swift -module-cache-path /tmp/ad-ocr-swift-cache \
  evals/dev/ad-image-ocr/vision_probe.swift /tmp/ad.png /tmp/vision-result
python3 evals/dev/ad-image-ocr/check_text.py /tmp/vision-result-full.txt
python3 evals/dev/ad-image-ocr/check_text.py /tmp/vision-result-tiled.txt
```

스크립트는 원본·타일의 텍스트, 좌표, 신뢰도, 실행 설정·시간을 각각 출력합니다. macOS 전용 개발 시험 도구이며 Cloudflare Worker에 포함하지 않습니다. 낮은 신뢰도의 원시 관측도 비교를 위해 남기며 이 스크립트의 `available`은 운영 공급자의 검토 필요 기준을 적용한 결과가 아닙니다.

Tesseract 5.5.2, 설치된 `kor+eng` 언어 자료로 실행했습니다.

```sh
OMP_THREAD_LIMIT=2 tesseract /tmp/ad.png /tmp/tesseract-psm3 -l kor+eng --psm 3 txt tsv
OMP_THREAD_LIMIT=2 tesseract /tmp/ad.png /tmp/tesseract-psm11 -l kor+eng --psm 11 txt tsv
python3 evals/dev/ad-image-ocr/check_text.py /tmp/tesseract-psm3.txt
python3 evals/dev/ad-image-ocr/check_text.py /tmp/tesseract-psm11.txt
```

Google OCR 연결 후에도 이 시안의 숫자·각주·위치를 다시 대조해야 합니다. 현재 로컬 타일 결과를 Google의 결과로 대신하지 않습니다. 더 다양한 실제 시안, 회전·저해상도·표·복잡한 각주를 별도 평가해야 하며 사용자 확인 단계는 유지합니다.
