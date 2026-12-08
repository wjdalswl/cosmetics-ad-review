# A ↔ B 규정 검색·증빙 검증 계약

한 번의 호출에서 광고 주장 하나를 검토합니다. A는 신청 접수 시 `request_id`, 주장마다 `claim_id`를 UUID v4로 발급합니다. 같은 주장의 두 API 호출에는 같은 ID 쌍을 사용하고 B는 모든 응답에 그 값을 그대로 반환합니다. 요청·응답에서 스키마 버전 필드는 생략합니다. 배열 필드는 내용이 없어도 `[]`로 반환합니다.

## A → B 요청

두 요청의 `claim_text`는 A가 확인한 광고 문구이며 `product`는 제품명(`name`), 제품군(`type`), 기능성 코드 배열(`functional_types`)입니다. 문구와 제품명은 공백을 제외하고 비어 있으면 안 됩니다. 기능성 코드는 한 개 이상이며 중복할 수 없고 `non_functional`은 단독으로 사용합니다.

- [규정 검색 요청](../src/shared/contracts/regulation-search-request.example.json)에서 B는 문구·제품군·기능성 코드로 등록된 규정·지침을 검색합니다. 현재 신청에 속한 서로 다른 PDF 1~4개의 UUID v4를 `evidence_file_ids`로 반드시 전달합니다. 파일 ID는 검색 조건으로 사용하지 않습니다.
- [증빙 검증 요청](../src/shared/contracts/evidence-request.example.json)에서 `evidence_file_ids`는 현재 신청에 속한 서로 다른 PDF 1~4개의 UUID v4입니다.

### 증빙 검증 HTTP 헤더

A가 B의 증빙 검증 API를 HTTP로 호출할 때 업로드 응답의 신청별 `access_token`을 다음 헤더로 전달합니다. 같은 신청에 업로드한 PDF 1~4개는 하나의 토큰을 공유합니다.

```http
Content-Type: application/json
X-Evidence-Access-Token: <업로드 응답의 access_token>
```

B의 수신 코드가 헤더 값을 서버 실행 문맥의 `accessToken`으로 전달해 파일 조회에 사용합니다. 이 토큰은 해당 신청의 파일 조회 권한이며 **B 서비스 자체의 인증과는 별도**입니다. 규정 검색 요청에는 증빙 접근 토큰이 필요하지 않습니다.

이는 확정한 전달 규약입니다. 실제 B API 호출·헤더 수신 연결은 후속 구현이며, JSON 검증 함수가 헤더를 읽거나 검증하지는 않습니다. 기존 PDF 다운로드의 `Authorization` 헤더 규약은 변경하지 않습니다.

## 규정 검색 응답

[검색 성공](../src/shared/contracts/regulation-search-response.example.json) · [검색 결과 없음](../src/shared/contracts/regulation-search-no-results-response.example.json)

| 필드 | 형식과 의미 |
| --- | --- |
| `request_id`, `claim_id` | 요청의 신청·주장 UUID |
| `status` | `ok` 관련 구절을 찾음 · `no_results` 검색을 완료했으나 결과 없음 · `error` 검색 실행 실패 |
| `results` | 관련도순 원문 구절 배열 |
| `results[].chunk_id`, `document_id` | 구절 ID와 공개 규정 문서의 판본 ID(문자열) |
| `results[].text`, `source_title`, `source_url` | 해당 위치의 원문, 문서 제목, 원문 출처 URL |
| `results[].page`, `section` | 1부터 시작하는 PDF 물리 페이지(정수)와 조·항·호 또는 절 제목(문자열). 각각 null 허용, 하나 이상 필수 |
| `results[].effective_from`, `effective_to` | 확인된 적용 시작일과 종료일. YYYY-MM-DD 또는 null |
| `limitations`, `errors` | 적용 시점 미확인 등 해석상의 한계(문자열 배열)와 검색 실행 오류(객체 배열) |

A는 원문과 출처를 광고 검토에 사용합니다. 검색 성공만으로 광고 허용 여부를 판정할 수 없습니다. A는 `no_results`를 “관련 규정을 찾지 못했습니다”, `error`를 “규정 검색을 완료하지 못했습니다”로 표시합니다.

## 증빙 검증 응답

[48시간 결과만 확인한 경우](../src/shared/contracts/evidence-response.example.json) · [임상시험보고서 조회에 실패한 경우](../src/shared/contracts/evidence-read-error-response.example.json)

| 필드 | 형식과 의미 |
| --- | --- |
| `request_id`, `claim_id` | 요청의 신청·주장 UUID |
| `status` | 이번 주장 하나의 종합 판정 |
| `reviewed_document_ids` | 입력 파일 중 내용을 실제 검토한 PDF의 UUID 배열 |
| `comparisons` | 이번 주장에 적용한 항목별 대조 결과 배열 |
| `comparisons[].field` | 제품 일치 여부(`product_identity`), 사용 조건(`usage_conditions`), 측정 시점(`measurement_time`), 효과 측정 지표(`endpoint`) |
| `comparisons[].claim_value`, `evidence_value` | 광고 문구·신청 제품 정보에서 가져온 비교 대상 값과 PDF에서 확인한 값. 각각 문자열 또는 null |
| `comparisons[].status`, `reason` | 해당 항목의 판정 코드와 이유(문자열) |
| `comparisons[].citations` | 항목별 원문 인용 배열. 각 인용은 입력 파일 UUID 그대로인 `document_id`, 1부터 시작하는 PDF 물리 페이지 `page`, 해당 페이지의 원문 `quote`로 구성 |
| `missing_information` | 검토한 자료에서 부족한 근거·측정값(문자열 배열) |
| `limitations` | 확인 범위와 판독상의 한계(문자열 배열) |
| `errors` | 파일 조회·PDF 처리 오류(객체 배열). 파일 오류에는 발생 단계 `stage`, 입력 파일 UUID `document_id`, 오류 코드 `code`, 설명 `message`를 기록 |

| 증빙 상태 | 의미 |
| --- | --- |
| `supported` | 제출 자료에서 핵심 조건과 결과를 확인함 |
| `partial` | 일부 조건은 확인했고 나머지는 근거가 부족함 |
| `mismatch` | 같은 비교 대상의 제품·수치·사용 조건 등이 명시적으로 다름 |
| `insufficient` | 판단에 필요한 자료나 측정값이 부족함 |
| `needs_review` | 이미지 페이지·모호한 표·문맥 등으로 사람의 확인이 필요함 |
| `error` | 파일 조회·파싱 실패로 검증을 수행할 수 없음 |

120시간 보습 주장에 48시간 보습 결과만 있으면 시간 항목은 `insufficient`, 종합은 `partial`입니다. 핵심 보고서 조회에 실패하면 종합은 `error`이며 이미 검토한 파일과 비교 결과는 유지합니다. 열지 못한 보고서의 측정값 유무는 알 수 없으므로 해당 실패는 `errors`에 기록합니다.

## 구현 및 기존 자료

[요청 검증기](../src/shared/contracts/types.ts)는 두 API 모두 신청·주장 UUID와 1~4개의 증빙 파일 UUID를 검증합니다. B 내부의 [verifyEvidence](../src/evidence/verify.ts)는 요청 검증, 신청별 PDF 조회, 항목별 비교를 거쳐 증빙 검증 응답을 반환합니다. 규정 검색 및 B의 HTTP 연결은 후속 구현입니다. [과거 요청 예시](../src/shared/contracts/evidence-request.v0.1.example.json)와 [개발 평가 자료](../evals/dev/evidence/README.md)는 v0.1 자료입니다.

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

A가 PDF 저장·UUID 발급·접근 토큰 관리를 담당합니다. 같은 Worker의 B 코드는 현재 신청의 토큰을 서버 실행 문맥으로 전달받아 `readEvidenceFile`로 PDF를 읽습니다. 별도 서비스의 B 코드는 공통 Worker의 R2 바인딩을 직접 사용하는 대신 [PDF 다운로드 HTTP 경로](evidence-storage.md#b가-읽는-방법)를 호출합니다. 접근 토큰은 위 A → B 검토 요청 JSON에 추가하지 않으며, 브라우저 코드나 모델 프롬프트·로그에 넣지 않습니다.

[파일 저장·조회 계약](evidence-storage.md)의 업로드·다운로드 HTTP 경로는 A의 파일 전달 기반입니다. B의 규정 검색·증빙 검증 API 수가 늘어나는 것은 아닙니다. 규정 검색·증빙 검증의 실제 엔드포인트와 처리 로직은 이번 파일 저장 구현에 포함하지 않습니다.
