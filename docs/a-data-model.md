# A 데이터 모델과 B 없이 개발하는 검토 흐름

1번 파트의 완료 기준은 신청·광고 입력·파일·주장·결과가 같은 ID와 타입을 사용하고, B 서버 없이 예시 응답으로 화면을 개발할 수 있는 상태입니다. 실제 OCR, 광고 판단, 결과 화면과 MCP 등록은 후속 단계입니다.

## 기존 계약과의 관계

기준은 [현재 API 계약](api-contract.md)과 `src/shared/contracts/`의 기존 요청 타입·JSON입니다. 이 구현은 기존 필드, 필수 여부, 상태 코드, 헤더, 검증 함수를 변경하지 않습니다. 현재 코드대로 **규정 검색과 증빙 검증 모두 증빙 PDF UUID 1~4개를 전달**합니다. 규정 검색의 파일 ID는 검색 조건이 아닙니다.

- [A→B 합의 문서](https://app.notion.com/p/convergencecs/A-B-API-43048da95aad80a88f5cd84143742940)
- [B→A 합의 문서](https://app.notion.com/p/convergencecs/B-A-API-43048da95aad807fa7d3f32e7efadea8)

응답 타입·파서는 A의 소비 모듈 `src/ad-review/b-responses.ts`에 둡니다. B가 새 모듈을 import하거나 개발 중인 검색·추출 코드를 변경할 필요가 없습니다. 최상위 `citations` 같은 새 응답 필드는 요구하지 않습니다. 원문 인용은 기존 `comparisons[].citations`를 사용합니다. B의 판정을 다시 계산하지 않으며 알 수 없는 추가 필드는 무시합니다.

## 모델과 ID

공통 내부 모델은 `src/shared/contracts/review-models.ts`에 있습니다. 자료형·필수 여부와 상태의 허용값을 코드에서 확인할 수 있습니다.

| 모델 | 보관하는 내용 |
| --- | --- |
| `Application` | 기존 제품명·제품군·기능성 코드, 광고 매체·문의, 기능성 보고/심사 여부, 영유아 사용 여부, 접근 주체, 생성 시점, 신청 상태 |
| `Attachment` | 기존 업로드 응답의 파일 ID·이름·크기, 신청 ID, 광고/증빙 용도, MIME, 저장 참조, 업로드 상태, 만료 시점 |
| `AdInput` | 직접 입력/파일 입력, 원본 파일·페이지·위치, 추출 상태, 원문, 사용자 확인 문구와 확인 여부, 입력 버전 |
| `Claim` | 신청·주장·입력 버전, 원문과 확인 문구의 범위, 주장 문구, 규칙 ID·검사 항목·필요 증빙 종류·파일 ID |
| `ReviewResult` | 주장별 상태·심각도·사유, 사용한 B 응답 연결, 규정/증빙 인용, 수정안·재검사 연결, 미확인 항목·규칙 기준일 |

```mermaid
flowchart LR
  A[신청 request_id] --> F[첨부파일 file_id]
  A --> I[광고 입력 input_id + version]
  I --> C[주장 claim_id]
  C --> E[증빙 file_id 목록]
  C --> R[검토 결과 result_id]
  R --> B[규정 검색·증빙 검증 응답]
  R --> P[이전 결과 recheck_of_result_id]
```

- 같은 신청의 모든 파일·입력·주장은 같은 `request_id`를 사용합니다.
- 같은 주장의 규정 검색과 증빙 검증은 같은 `claim_id`를 사용합니다.
- 원문과 사용자 확인 문구를 별도로 보존합니다. 범위는 JavaScript 문자열의 UTF-16 인덱스이며 시작 포함·끝 제외입니다. OCR에서 `12O`로 읽힌 원문을 보존하면서 확인 문구 `120`을 API에 보낼 수 있습니다.
- 수정한 광고 입력은 같은 `input_id`의 증가한 `version`으로 보존합니다. 수정본에서 다시 추출한 주장은 새 `claim_id`를 사용합니다. 새 결과는 해당 입력 버전을 가리키며 재검사라면 이전 `result_id`를 함께 기록합니다.
- B 응답에 입력 버전을 추가하지 않습니다. A가 호출할 때의 `input_version`과 응답의 기존 신청·주장 ID를 연결합니다. 화면은 현재 선택한 신청·주장·입력 버전과 맞는 결과를 사용해야 합니다.
- `validateReviewCase`는 데이터 연결을 검사합니다. 파일이 실제 업로드되었는지 인증하는 함수는 아닙니다. `createClaimRequest`는 연결 검사에 더해 업로드 상태·MIME·만료 시점을 확인한 뒤 기존 요청 검증기를 사용합니다. 실제 파일 접근 권한 확인은 기존 저장소 함수에서 수행합니다.
- `principal.id`는 접근 주체의 불투명 식별자입니다. 신청별 파일 토큰과 다릅니다. 저장 키와 내부 원문 전체를 B 요청이나 화면에 통째로 직렬화하지 않습니다.

## 내부 모델에서 API로 보내는 값

| API 필드 | 내부 데이터 |
| --- | --- |
| `request_id` | `Claim.request_id` = `Application.request_id` |
| `claim_id` | 확인한 입력 버전에서 발급한 `Claim.claim_id` |
| `claim_text` | 사용자 확인 문구 범위와 일치하는 `Claim.text` |
| `product` | 기존 `ProductInfo` 형식의 `Application.product` |
| `evidence_file_ids` | 현재 신청의 업로드 완료·미만료 증빙 PDF ID 1~4개 |
| `X-Evidence-Access-Token` | A의 서버 실행 문맥. 증빙 검증 HTTP 호출에만 전달 |

광고 위치·입력 버전·접근 주체·수정안 등의 내부 필드를 요청 JSON에 추가하지 않습니다. 서버 전용 HTTP 어댑터에는 실제 B URL과 필요한 서비스 인증 설정을 주입합니다. 기본 URL이나 새로운 B 경로를 만들지 않으며, 신청별 토큰은 서비스 공통 헤더에 넣지 않습니다.

## 예시 모드

아래 코드는 A 모듈에서 사용할 수 있는 흐름입니다. 별도 웹 앱을 만들거나 B 서버를 실행할 필요가 없습니다.

```ts
import { createReviewFixture } from '../src/ad-review/review-fixture';
import { createBClient } from '../src/ad-review/b-client';
import { createPendingClaimReview, runClaimReview } from '../src/ad-review/review-flow';

const review = createReviewFixture();
const claimId = review.claims[0].claim_id;
const client = createBClient({ mode: 'mock', scenario: 'partial', delayMs: 200 });

let view = createPendingClaimReview(review, claimId, client.mode);
// view의 두 호출 상태는 processing입니다. 이 값을 빌더 표시 데이터로 사용할 수 있습니다.
view = await runClaimReview(review, claimId, client);
// view.source === 'mock': 화면에서 합성 예시임을 표시합니다.
```

`createReviewFixture`는 광고 파일 1개·증빙 PDF 2개·확인한 주장 2개·미검토 결과를 같은 신청에 연결합니다. 각 호출은 독립적인 데이터를 반환합니다. 저장 참조와 인용은 합성 데이터이며 실제 파일을 업로드하거나 조회하지 않습니다. 기존 `evals/dev/`의 v0.1 평가 자료를 새 API 응답으로 사용하지 않습니다.

| `scenario` | 예시 |
| --- | --- |
| `supported`, `partial`, `mismatch`, `insufficient` | 근거 확인·일부 확인·불일치·자료 부족 |
| `needs_review` | 모호한 표 등 사람의 원문 확인이 필요한 상태 |
| `no_results`, `search_error` | 규정 검색 결과 없음·검색 실행 오류 |
| `file_read_error` | 일부 파일 조회 실패. 이미 확인한 파일·비교 결과는 보존 |
| `extraction_failed` | PDF 추출 실패 |
| `partial_extraction` | 일부 페이지 추출 후 이미지 페이지 확인 필요. 증빙 `partial`과 별개 |
| `api_error`, `timeout` | 응답을 받지 못한 A 호출 실패 |

처리 중은 `delayMs`와 `createPendingClaimReview`로 확인합니다. `processing`·시간 초과·통신 오류는 A의 `BCallState`이며 B의 판정 코드에 추가하지 않습니다. `received`는 응답 수신을 뜻하므로 그 안의 B `status: error`와 A의 통신 `failed`를 구분합니다. 검색 결과 없음과 증빙 근거 확인을 최종 광고 적합 판정으로 바꾸지 않습니다. `final_review`는 실제 A 검토 엔진이 연결되기 전까지 `not_evaluated`입니다.

## 실제 B 구현으로 전환

`createBClient({ mode: 'live', transport })`에 `BTransport` 구현체를 전달합니다. 같은 Worker의 함수를 연결하거나 `createHttpBTransport({ regulationUrl, evidenceUrl, serviceHeaders })`를 사용할 수 있습니다. 화면의 `runClaimReview` 호출은 같습니다. HTTP 증빙 호출은 `runClaimReview(review, claimId, client, { accessToken })`처럼 서버에서 받은 신청별 토큰을 문맥으로 전달합니다. 새 토큰을 임의 생성하지 않습니다.

HTTP 어댑터는 기존 JSON과 `Content-Type: application/json`, 증빙 전용 `X-Evidence-Access-Token`을 전달합니다. 오류 본문·인증정보는 화면에 전달하지 않으며, 기본 제한 시간은 15초입니다. 실패 시 예시 결과로 자동 대체하지 않습니다. 실제 B URL 연결·통합 검증과 빌더/MCP 등록은 해당 기능 구현 단계에서 수행합니다.

## 검증

Node 22.12 이상 중 저장소의 `engines` 조건에 맞는 버전에서 실행합니다.

```sh
npm ci
npm run check
# 새 데이터 흐름만 확인
npm test -- tests/review-models.test.ts tests/b-responses.test.ts tests/b-client.test.ts tests/review-flow.test.ts
```

검사는 기존 JSON 4개의 호환성, 신청·파일·주장·입력 버전 연결, 원문/확인문구 구분, 최신 계약을 따르는 모든 예시, HTTP 본문과 헤더, 오류·취소·시간 초과, 다른 API 성공 결과 보존을 확인합니다. 외부 B API·원격 R2 호출이나 배포는 하지 않습니다. 이 검증은 광고 판정 정확도 평가가 아닙니다.
