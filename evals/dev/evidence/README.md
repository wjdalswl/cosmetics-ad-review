# 증빙 대조 개발용 합성 사례 (dev-0.1)

B의 증빙 PDF 추출·인용 검증·광고 주장 대조를 개발하고 튜닝할 때 쓰는 **합성 데이터**입니다. 회사·제품·시험기관·인물·수치는 모두 가상이며, 모든 PDF 하단에 "합성 테스트 자료"를 표기했습니다. 최종 성능평가에는 쓰지 않습니다(`evals/holdout/` 별도).

## 구성

```
evals/dev/evidence/
├── README.md
├── manifest.json              # 사례 목록, 데이터 버전, 시드, 항목별 기대 상태
├── shared/
│   └── formula-report.pdf     # 의뢰사 성분 분석·처방 표준 보고서 (case-01과 같은 제품·Lot)
├── cases/
│   ├── case-01-normal/        # report.pdf + expected.json
│   ├── …
│   ├── case-11-no-documents/  # expected.json만 있음
│   └── case-12-corrupted/     # 손상된 report.pdf + expected.json
└── generator/                 # 재생성·검증 스크립트 (개발 도구)
```

1~12번의 기본 광고 주장은 "1회 사용으로 120시간 보습 지속"이고 제품은 `담결 세라 장벽 크림`(일반 화장품)입니다. case-05만 수치 주장("1회 사용 120시간 후 피부 수분량 13% 증가")을 씁니다.

13번은 별도로 작성한 서술형 PDF입니다. 비교 테스트는 1·13·4번 각각에 같은 문구 “120시간 보습”을 사용하며 13번의 요청 ID 자리표시자는 호출 시 UUID로 교체합니다.

## 사례와 기대 판정

| 사례 | 바꾼 조건 | product_identity | usage_conditions | measurement_time | endpoint | 종합 |
|---|---|---|---|---|---|---|
| case-01-normal | 없음 | supported | supported | supported | supported | supported |
| case-02-product-mismatch | 다른 제품(로션, 다른 처방 번호) | **mismatch** | supported | supported | supported | 미정 (제안 mismatch) |
| case-03-usage-mismatch | 1일 2회, 5일간 반복 도포 | supported | **mismatch** | supported | supported | 미정 (제안 mismatch) |
| case-04-time-insufficient | 48시간까지만 측정 | supported | supported | **insufficient** | supported | 미정 (제안 partial) |
| case-05-unit-percent-missing | 변화율(%) 미기재, 광고는 13% 주장 | supported | supported | supported | **insufficient** | 미정 (제안 partial) |
| case-06-not-significant | 120시간 비유의 명시 | supported | supported | supported | **mismatch** | 미정 (제안 mismatch) |
| case-07-significance-missing | p값·유의성 서술 없음 | supported | supported | supported | **insufficient** | 미정 (제안 partial) |
| case-08-image-results | 7장 이후가 이미지 페이지 | supported | supported | **needs_review** | **needs_review** | 미정 (제안 needs_review) |
| case-09-product-alias | 제품명 띄어쓰기·용량 표기만 다름 | supported | supported | supported | supported | supported |
| case-10-ambiguous-table | 96·120시간 열 제목 병합 | supported | supported | **needs_review** | **needs_review** | 미정 (제안 needs_review) |
| case-11-no-documents | 제출 자료 없음 | - | - | - | - | insufficient |
| case-13-narrative-report | 표 없이 본문에 120시간 실측 결과를 기재 | supported | 해당 없음 | supported | supported | supported |
| case-12-corrupted | 손상된 PDF | - | - | - | - | error |

**종합 상태가 "미정"인 사례**는 항목별 결과를 합치는 규칙이 A와 합의되지 않아 `expected_status.value`를 `null`로 두고 `proposal`에 제안값만 적었습니다. 합의 후 값을 채웁니다.

## 판정 기준

공통 계약 v0.1(`docs/api-contract.md`)의 상태값과 checks 코드를 그대로 씁니다. 각 check의 범위는 아래처럼 정했습니다. **A 확인이 필요합니다.**

- `product_identity`: 시험 제품이 광고 제품과 같은지. 띄어쓰기·용량 표기 차이는 같은 제품으로 봅니다.
- `usage_conditions`: 사용 횟수·방법이 광고와 같은지.
- `measurement_time`: 광고가 주장한 시점의 측정값이 원문에 있는지.
- `endpoint`: 측정 지표가 주장 효능에 맞고, **측정한 마지막 시점**에서 결과 방향·단위·유의성이 원문으로 확인되는지. 그래서 case-04는 48시간까지 유의하므로 endpoint가 supported이고, 120시간 부족은 measurement_time에서만 다룹니다.
- 원문에 없는 수치는 계산해서 확정하지 않습니다(case-05). 시점이나 값을 특정할 수 없으면 추측하지 않고 `needs_review`로 둡니다(case-08, case-10).
- 48시간 자료만으로 120시간 주장이 거짓이라고 판정하지 않습니다(case-04). 비유의가 원문에 명시된 경우만 `mismatch`입니다(case-06).

## expected.json 필드

| 필드 | 내용 |
|---|---|
| `request` | A가 보내는 증빙 대조 요청 (계약 v0.1 형식) |
| `documents` | 문서 ID, 파일명, 페이지 수, 이미지 페이지 번호 |
| `expected_extraction` | 시험 정보 필드별 정답 값과 근거. 값을 확정할 수 없으면 `value: null`과 `reason` |
| `expected_comparisons` | check별 `field`, `claim_value`, `evidence_value`, `status`, `citations`, `reason` |
| `expected_status` | 종합 상태 (`value`), 미정이면 `proposal`과 `note` |
| `missing_information` | 추가로 필요한 자료 |
| `review` | 교차 검토 기록 (현재 비어 있음) |

인용(`citations`, 추출 근거)은 `document_id`, PDF **물리 페이지**(1부터), `quote`로 구성합니다. `quote`는 해당 페이지 텍스트에 **공백·줄바꿈을 제외하고** 그대로 들어 있는 문자열입니다. 표의 값은 한 행을 공백으로 이은 형태입니다(예: `120시간 후 36.2 ± 3.8 +13.0% <0.001`).

## 재생성과 검증

```bash
cd evals/dev/evidence
python3 generator/make_cases.py    # PDF·expected.json·manifest.json 재생성
python3 generator/verify_cases.py  # 인용·페이지·이미지 페이지·손상 파일 검증
```

- 필요 도구: Python 3, numpy, scipy, pypdf, Pillow, playwright(Python) + Chrome, poppler-utils(`pdftotext`, `pdftoppm`), Noto Sans CJK KR 폰트. 제품 코드의 런타임과 무관한 개발 도구입니다.
- 원자료는 고정 시드(normal 20260926, fade 20260927)로 생성하며 `generator/simdata-output.json`에 저장합니다. 두 문서(`shared/formula-report.pdf`, case-01)의 시험 수치는 같은 원자료에서 나왔습니다.
- PDF 폰트는 Chrome이 서브셋으로 포함합니다. 폰트 파일은 커밋하지 않습니다.
- 현재 검증 결과: 인용 164건 확인, 실패 없음.

## 교차 검토 요청 (A)

1. 위 check 범위 정의, 특히 endpoint와 measurement_time의 구분
2. case-10 판정: 병합된 열 제목에서 왼쪽 96시간, 오른쪽 120시간으로 읽을 수도 있습니다. 이를 `needs_review`로 둘지
3. 종합 상태 규칙 (미정 8개 사례의 `proposal`)

검토가 끝나면 각 `expected.json`의 `review.cross_checked_by`에 기록합니다.
