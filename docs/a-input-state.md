# 광고 문구 확인·수정과 입력 버전 관리

`120시간 보습`을 `48시간 보습`으로 수정하면 이전 검토 결과는 새 문구에 대한 결과가 아닙니다. A의 `src/ad-review/input-state.ts`는 확인 문구를 새 버전으로 보관하고, 분석할 문구와 다시 검토해야 하는 결과를 구분합니다.

## 구현 범위

기존 [A 내부 모델](a-data-model.md)을 사용하는 순수 함수입니다. 입력 객체를 수정하지 않고 복사한 결과를 반환합니다. B의 요청·응답·상태·헤더, 공통 모델, B 구현은 변경하지 않습니다. 빌더·MCP·파일 전송·R2·배포와도 독립적입니다.

이 모듈은 광고 입력 상태 관리 로직입니다. 실제 OCR, 확인 화면, 영구 저장, 주장 자동 추출, 최종 광고 판정은 수행하지 않습니다. `Application.status`도 자동 변경하지 않습니다. 입력 문구 확인 완료는 신청 전체나 광고 검토 완료와 다릅니다.

| 함수 | 동작 |
| --- | --- |
| `appendDirectInput` | 직접 입력한 문구를 버전 1의 미확인 입력으로 추가 |
| `appendExtractedInput` | 이미 추출된 원문·파일·페이지·위치·추출 상태를 미확인 입력으로 추가 |
| `confirmInputSegments` | 지정한 구간의 사용자 확인 문구·시점을 새 버전으로 추가 |
| `getCurrentAnalysisInputs` | 입력별 최신 버전의 분석 가능한 구간과 남은 미확인 구간 반환 |
| `getReviewFreshness` | 저장된 결과 또는 비동기 응답을 현재 입력과 비교해 `current` / `needs_recheck` 반환 |
| `assertCurrentClaim` | B 호출 직전 과거 버전 주장 차단. 기존 `createClaimRequest`에서 사용 |

## 확인과 수정

- 직접 입력도 확인 전에는 분석 대상이 아닙니다. 입력의 처음 버전은 1이며, 최초 확인도 새 버전 2를 만듭니다.
- 한 번의 확인으로 여러 구간을 함께 갱신할 수 있습니다. 같은 입력의 다른 구간과 이전 입력·주장·결과는 보존합니다.
- `raw_text`와 사용자 확인 `text`는 별개입니다. `12O시간`을 `120시간`으로 확인해도 원문은 남습니다. 저장할 문구를 trim하거나 숫자·단위·줄바꿈·각주를 변형하지 않습니다. 빈 값 여부를 검사할 때만 trim합니다.
- 이미 확인한 문구와 정확히 같으면 기존 버전과 확인 시점을 유지합니다. 내용 없는 재전송으로 재검토가 발생하지 않습니다.
- `expected_version`이 최신 버전과 다르면 수정을 거부합니다. 확인 시각은 신청 생성 시각과 해당 입력의 이전 확인 시각보다 빠를 수 없습니다.
- `needs_ocr` / `error` 구간도 사용자가 문구를 직접 확인해 넣으면 분석 대상으로 사용할 수 있습니다. 원래 추출 상태와 원문은 그대로 남으므로 OCR 성공으로 기록하지 않습니다.

```ts
import { createReviewFixture } from '../src/ad-review/review-fixture';
import { confirmInputSegments, getCurrentAnalysisInputs, getReviewFreshness } from '../src/ad-review/input-state';

const original = createReviewFixture(new Date('2026-12-08T00:00:00.000Z'));
const revised = confirmInputSegments(original, {
  input_id: original.ad_inputs[0].input_id,
  expected_version: 1,
  confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }],
  confirmed_at: '2026-12-08T00:01:00.000Z',
});

const input = getCurrentAnalysisInputs(revised)[0];
// input.input_version === 2
// input.analysis_segments[0].confirmation.text === '48시간 보습'
// input.analysis_segments[0].raw_text === '12O시간 보습'
const freshness = getReviewFreshness(revised, original.results[0]);
// { status: 'needs_recheck', current_input_version: 2 }
// original의 문구·주장·결과는 변경하지 않았습니다.
```

분석에는 `analysis_segments`의 확인 문구만 전달합니다. `pending_segments`는 아직 확인하지 않은 구간을 안내하기 위한 데이터입니다. 부분 확인은 `partially_confirmed`로 표시하며, 구간이 없는 입력도 `unconfirmed`로 남습니다. 최신 버전에 미확인 구간이 있다고 과거 버전의 확인 문구로 대신하지 않습니다.

## 수정 이후의 결과와 호출

버전은 같은 `input_id` 안에서 비교합니다. 한 광고 입력을 수정해도 다른 입력의 결과는 바뀌지 않습니다. 입력 하나의 일부 구간을 수정한 경우에는 문맥이 달라질 수 있으므로 그 입력의 모든 이전 버전 결과에 `needs_recheck`를 반환합니다. 과거 결과의 사유·인용·B 상태를 덮어쓰거나 삭제하지 않습니다.

기존 `createClaimRequest`와 이를 사용하는 `createPendingClaimReview` / `runClaimReview`는 이전 버전의 주장 ID로 호출하면 B에 요청을 보내기 전에 거부합니다. 새 버전의 확인 문구에서 새 주장 ID와 위치를 준비하는 과정은 후속 주장 추출 단계입니다. 기존 주장의 버전이나 문구를 바꿔 재사용하지 않습니다.

호출 시작 이후 문구가 바뀔 수도 있습니다. 결과 표시 시에는 반드시 **응답 도착 후의 최신 신청 상태**로 `getReviewFreshness`를 계산합니다. `current`는 입력 버전이 같다는 의미이며, B 검증 성공이나 최종 광고 적합 판정을 뜻하지 않습니다.

```ts
const response = await runClaimReview(snapshotAtStart, claimId, client);
// latestReview는 응답이 도착한 시점에 저장소/상태 관리에서 다시 얻은 값입니다.
const freshness = getReviewFreshness(latestReview, response);
// needs_recheck이면 과거 결과 이력으로 표시하고 현재 문구의 결과로 사용하지 않습니다.
```

순수 함수는 전달받은 상태 안에서만 버전을 검사합니다. 실제 저장 연동 시에는 최신 상태 읽기·버전 비교·저장을 하나의 원자적 작업으로 처리해야 합니다. 같은 과거 스냅샷을 두 저장 요청에 넘기는 것만으로 동시 수정 충돌이 해결되지는 않습니다.

## 검증

Node 22에서 저장소 전체 검사는 `npm run check`입니다. 새 동작만 확인하려면 다음을 실행합니다.

```sh
npm test -- tests/input-state.test.ts tests/input-state-flow.test.ts
```

이 검사는 입력·결과 이력과 B 호출 경계를 확인합니다. 실제 빌더 화면·OCR·저장소·B 서버 연결은 시험하지 않습니다.
