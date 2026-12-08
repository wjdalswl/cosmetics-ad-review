# A ↔ B 공통 계약 초안 v0.1

병렬 개발용 초안입니다. 제품 코드는 Java 21·Spring Boot로 구현합니다. 업로드·저장 방식, MCP 도구명, Java DTO와 런타임 검증 규칙은 구현하면서 함께 정합니다. 예시 JSON은 합성 데이터입니다.

## 공통 규칙

- `schema_version`, `request_id`, `claim_id`로 버전·신청·주장을 식별합니다.
- 제품의 `functional_status`는 `unknown | general | functional`이며 미입력을 일반 화장품으로 간주하지 않습니다.
- `document_ids`는 해당 신청의 제출 자료를 가리킵니다. 다른 신청의 자료를 검색·반환하지 않습니다.
- `page`는 PDF 파일의 1부터 시작하는 물리 페이지입니다. 인쇄된 페이지 번호는 필요하면 별도 필드로 둡니다.
- 원문 인용은 `document_id`, `page` 또는 `section`, `quote`를 포함합니다. 없는 페이지·인용을 생성하지 않습니다.

## A → B 증빙 대조

`schema_version`, `request_id`, `claim_id`, `claim_text`, `product`, `required_evidence_types`, `checks`, `document_ids`를 전달합니다.

[요청 예시](contracts/evidence-request.example.json)

## B → A 증빙 결과

`schema_version`, `request_id`, `claim_id`, `status`, `reviewed_document_ids`, `comparisons`, `citations`, `missing_information`, `limitations`, `errors`를 반환합니다.

| status | 의미 |
| --- | --- |
| supported | 확인한 자료·조건 범위에서 뒷받침됨. 법적 적합성·원문 진위 보증이 아님 |
| partial | 일부 항목을 확인했으며 나머지 확인이 필요함 |
| mismatch | 원문에서 명시적으로 다른 제품·수치·조건 등을 확인함 |
| insufficient | 제출 자료가 없거나 주장 확인에 필요한 정보가 부족함 |
| needs_review | 해석·OCR·문맥 등이 불명확해 추가 확인이 필요함 |
| error | 파일 처리·검색 등 실행 실패. 자료 부족으로 바꾸지 않음 |

각 comparison에는 `field`, `claim_value`, `evidence_value`, `status`, `citations`, `reason`을 포함하는 방향으로 구현합니다. 값이 없으면 `null`을 사용하고 추측으로 채우지 않습니다. 120시간 주장에 48시간 측정 자료만 있으면 120시간 확인 부족이며, 그 사실만으로 효과의 거짓을 단정하지 않습니다.

[응답 예시](contracts/evidence-response.example.json)

## 규정 검색

요청: `request_id`, `claim_id`, `query`, `product`, `review_date`, `top_k`.

응답: `status`(`ok | no_results | error`), `results`, `errors`. 각 결과에 `chunk_id`, `document_id`, `text`, `source_title`, `source_url`, `page`/`section`, `effective_from`, `effective_to`를 포함합니다. 적용 시점을 확인하지 못한 경우 `null`과 한계를 표시합니다. 검색 점수를 법적 확신도로 표시하지 않습니다.
