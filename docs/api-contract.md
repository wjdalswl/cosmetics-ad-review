# A → B 요청 계약 v0.2

B에 요청할 기능은 **규정 검색**과 **증빙 검증** 두 개입니다. 이 문서는 합의한 요청을 정의하며, B → A 응답 형식은 B 작성 대기입니다. `v0.2`는 문서 버전이며 요청 JSON에 `schema_version`을 추가하지 않습니다.

## 요청 형식

규정 검색은 A가 광고 문구·이미지에서 추출하고 확인한 주장과 제품 정보를 전달합니다.

```json
{
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "claim_text": "120시간 보습",
  "product": {
    "name": "합성 예시 크림",
    "type": "skin_care",
    "functional_types": ["non_functional"]
  }
}
```

증빙 검증은 같은 필드에 `evidence_file_ids`를 추가합니다. 실제 PDF 대신 R2에 저장된 파일의 ID를 1~4개 보냅니다.

```json
{
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "claim_text": "120시간 보습",
  "product": {
    "name": "합성 예시 크림",
    "type": "skin_care",
    "functional_types": ["non_functional"]
  },
  "evidence_file_ids": [
    "f73e832d-6e71-4a92-8c9e-1f97d59b83a0",
    "e2b492c8-4c13-47d0-a65f-2ec8bc354a91"
  ]
}
```

## 공통 검증 규칙

- `request_id`와 각 `evidence_file_ids` 값은 UUID v4입니다. 같은 신청의 재검토에는 같은 신청·파일 ID를 사용합니다. 증빙 파일 ID는 중복할 수 없습니다.
- `claim_text`, `product.name`은 앞뒤 공백을 제외하고 비어 있지 않은 문자열입니다. 제품명을 주장 문구에서 추측해 채우지 않습니다.
- `product.type`은 아래 코드 중 하나인 문자열입니다. 크림 예시는 `cream` 대신 `skin_care`를 사용합니다.
- `functional_types`는 하나 이상의 서로 다른 코드 배열입니다. `[]`은 거부합니다. `non_functional`은 단독으로만 사용하며 나머지 기능성 코드는 복수 선택할 수 있습니다.
- 두 검증 함수는 알 수 없는 필드와 누락된 필수 값을 거부합니다. UUID는 소문자로, 주장·제품명은 앞뒤 공백을 제거한 값으로 반환합니다.
- UUID와 코드의 형식 검증은 파일 접근 권한이나 광고 적합성 검증이 아닙니다. 실제 파일 소속·만료·접근 권한은 파일 조회 단계에서 확인합니다.

TypeScript 타입과 `validateRegulationSearchRequest`, `validateEvidenceVerificationRequest`는 [types.ts](../src/shared/contracts/types.ts)에 있습니다. [요청 예시](../src/shared/contracts/README.md)도 동일한 규칙을 사용합니다.

## `functional_types` 공통 코드

| 화면 선택 항목 | 서버 코드 |
| --- | --- |
| 기능성화장품 아님 | `non_functional` |
| 미백 | `whitening` |
| 주름개선 | `wrinkle_improvement` |
| 자외선차단 | `uv_protection` |
| 염모(탈염·탈색 포함) | `hair_coloring` |
| 제모 | `hair_removal` |
| 탈모 증상 완화 | `hair_loss_relief` |
| 여드름성 피부 완화 | `acne_prone_skin_relief` |
| 피부장벽 기능 회복으로 가려움 등 개선 | `skin_barrier_itch_relief` |
| 튼살로 인한 붉은 선을 엷게 함 | `stretch_mark_redness_relief` |

## `product.type` 공통 코드

합의한 화장품 13개 제품군을 화면 선택지로 사용하고, 분류를 확정하지 못한 입력을 위한 서비스 보조값 `etc`를 둡니다. 영문 코드는 서비스가 정한 값이며 정부가 발급한 분류 코드가 아닙니다. 제품군 선택만으로 법적 적합성을 판정하지 않습니다.

| 화면 선택 항목 | 서버 코드 |
| --- | --- |
| 만 3세 이하의 영유아용 제품류 | `infant_care` |
| 목욕용 제품류 | `bath` |
| 인체 세정용 제품류 | `cleansing` |
| 눈 화장용 제품류 | `eye_makeup` |
| 방향용 제품류 | `fragrance` |
| 두발 염색용 제품류 | `hair_coloring` |
| 색조 화장용 제품류 | `color_makeup` |
| 두발용 제품류 | `hair_care` |
| 손발톱용 제품류 | `nail_care` |
| 면도용 제품류 | `shaving` |
| 기초화장용 제품류 | `skin_care` |
| 체취 방지용 제품류 | `deodorant` |
| 체모 제거용 제품류 | `hair_removal` |
| 기타·분류 확인 필요 | `etc` |

## 파일 접근과 담당 범위

A가 PDF 저장·UUID 발급·접근 토큰 관리를 담당합니다. B는 현재 신청에 연결된 토큰을 서버 호출 문맥으로 전달받아 `readEvidenceFile`로 PDF를 읽습니다. 접근 토큰은 위 A → B 검토 요청 JSON에 추가하지 않으며, 브라우저 코드나 모델 프롬프트·로그에 넣지 않습니다.

[파일 저장·조회 계약](evidence-storage.md)의 업로드·다운로드 HTTP 경로는 A의 파일 전달 기반입니다. B의 규정 검색·증빙 검증 API 수가 늘어나는 것은 아닙니다. 규정 검색·증빙 검증의 실제 엔드포인트와 처리 로직은 이번 파일 저장 구현에 포함하지 않습니다.

## 과거 v0.1 및 B 응답

[B 개발용 평가 자료](../evals/dev/evidence/README.md)와 [기존 응답 예시](../src/shared/contracts/evidence-response.example.json)는 **v0.1 초안**입니다. 해당 자료는 보존하며 최신 요청으로 통과한다고 가정하지 않습니다. [과거 요청 예시](../src/shared/contracts/evidence-request.v0.1.example.json)도 별도로 보존합니다.

| 과거 v0.1 필드 | 이번 요청 계약 |
| --- | --- |
| `document_ids` | `evidence_file_ids` (UUID v4, 1~4개) |
| `product.functional_status`와 빈 기능성 배열 | `product.functional_types`의 명시적 선택 |
| `claim_id`, `schema_version`, `checks`, `required_evidence_types` | 현재 요청에 포함하지 않음 |
| 규정 검색 `query`, `review_date`, `top_k` | 현재 요청은 `claim_text`와 제품 정보 사용 |

B는 응답 형식을 정할 때 파일 ID와 인용 문서를 연결하는 방식도 함께 정해야 합니다. 기존 평가 자료의 `document_id`를 새 요청 ID와 자동으로 같은 값이라고 해석하지 않습니다. PDF 물리 페이지는 1부터 세며, 자료 부족·명시적 불일치·추출 실패를 구분하고 원문에 없는 근거를 생성하지 않는 원칙은 유지합니다.
