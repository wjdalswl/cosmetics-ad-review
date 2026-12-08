import { describe, expect, it } from 'vitest';
import {
  appendDirectInput, appendExtractedInput, confirmInputSegments,
  getCurrentAnalysisInputs, getReviewFreshness, assertCurrentClaim,
} from '../src/ad-review/input-state';
import { createReviewFixture } from '../src/ad-review/review-fixture';
import type { AdSegment, ReviewCase } from '../src/shared/contracts/review-models';

const now = new Date('2026-12-08T00:00:00.000Z');
const firstTime = '2026-12-08T00:01:00.000Z';
const nextTime = '2026-12-08T00:02:00.000Z';
const inputId = 'a58c41e2-9ea1-4c28-88af-2aebc95c8f61';
const anotherInputId = 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61';

function emptyReview(): ReviewCase {
  const review = createReviewFixture(now);
  review.ad_inputs = [];
  review.claims = [];
  review.results = [];
  review.application.status = 'draft';
  return review;
}

function extractedSegments(): Array<Omit<AdSegment, 'confirmation'>> {
  return createReviewFixture(now).ad_inputs[0].segments.map(({ confirmation: _confirmation, ...segment }) => segment);
}

function withExtractedInput(segments = extractedSegments()): ReviewCase {
  const review = emptyReview();
  return appendExtractedInput(review, { input_id: inputId, file_id: review.attachments[0].file_id, segments });
}

describe('광고 입력 생성과 확인', () => {
  it('직접 입력의 숫자·단위·각주·공백을 그대로 보존하고 확인 전 분석을 막는다', () => {
    const original = emptyReview();
    const before = structuredClone(original);
    const text = '  💧 48시간 보습, 12.5%*\n*1일 2회 사용 시 — 효능을 보증하지 않음.\t';
    const review = appendDirectInput(original, { input_id: inputId, text });
    expect(original).toEqual(before);
    expect(review.ad_inputs).toEqual([{
      input_id: inputId, request_id: original.application.request_id, version: 1,
      source: { kind: 'direct' }, segments: [{
        segment_id: 'text', page: null, location: null, raw_text: text,
        text_status: 'available', confirmation: { status: 'unconfirmed' },
      }],
    }]);
    expect(getCurrentAnalysisInputs(review)).toMatchObject([{
      input_id: inputId, input_version: 1, status: 'unconfirmed', analysis_segments: [],
      pending_segments: [{ raw_text: text }],
    }]);
    const confirmed = confirmInputSegments(review, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'text', text }], confirmed_at: firstTime,
    });
    expect(getCurrentAnalysisInputs(confirmed)).toMatchObject([{
      input_id: inputId, input_version: 2, status: 'confirmed', pending_segments: [],
      analysis_segments: [{ raw_text: text, confirmation: { status: 'confirmed', text, confirmed_at: firstTime } }],
    }]);
  });

  it('사용자가 지정한 직접 입력 구간 ID를 사용한다', () => {
    const review = appendDirectInput(emptyReview(), { input_id: inputId, segment_id: 'body-and-note', text: '본문\n*각주' });
    expect(review.ad_inputs[0].segments[0].segment_id).toBe('body-and-note');
  });

  it('광고 파일의 추출 구간은 모두 미확인으로 시작하고 인자와 반환값을 공유하지 않는다', () => {
    const original = emptyReview();
    const before = structuredClone(original);
    const segments = extractedSegments();
    const expected = structuredClone(segments);
    const review = appendExtractedInput(original, {
      input_id: inputId, file_id: original.attachments[0].file_id, segments,
    });
    expect(original).toEqual(before);
    expect(review.ad_inputs[0].segments).toEqual(expected.map(segment => ({ ...segment, confirmation: { status: 'unconfirmed' } })));
    segments[0].raw_text = '호출자가 인자를 변경';
    segments[0].location!.x = 0.5;
    expect(review.ad_inputs[0].segments[0]).toMatchObject(expected[0]);
    review.application.product.name = '반환값만 변경';
    review.attachments[0].storage!.key = 'another-key';
    expect(original).toEqual(before);
  });

  it('120시간을 48시간으로 확인해도 OCR 원문·위치·추출 상태와 이전 결과를 보존한다', () => {
    const original = createReviewFixture(now);
    const before = structuredClone(original);
    const updated = confirmInputSegments(original, {
      input_id: inputId, expected_version: 1,
      confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }], confirmed_at: firstTime,
    });
    expect(original).toEqual(before);
    expect(updated.ad_inputs).toHaveLength(2);
    expect(updated.ad_inputs[0]).toEqual(before.ad_inputs[0]);
    const latest = updated.ad_inputs[1];
    expect(latest.version).toBe(2);
    expect(latest.source).toEqual(before.ad_inputs[0].source);
    expect(latest.segments[0]).toEqual({
      ...before.ad_inputs[0].segments[0],
      confirmation: { status: 'confirmed', text: '48시간 보습', confirmed_at: firstTime },
    });
    expect(latest.segments[1]).toEqual(before.ad_inputs[0].segments[1]);
    expect(latest.segments[0].raw_text).toBe('12O시간 보습');
    expect(updated.claims).toEqual(before.claims);
    expect(updated.results).toEqual(before.results);
    latest.segments[0].location!.x = 0.5;
    updated.results[0].unknown_items.push('반환값만 변경');
    expect(updated.ad_inputs[0]).toEqual(before.ad_inputs[0]);
    expect(original).toEqual(before);
  });

  it('일부만 확인하면 미확인 구간을 함께 보여 주고 확인한 구간만 분석한다', () => {
    const initial = withExtractedInput();
    const partial = confirmInputSegments(initial, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-1', text: '120시간 보습' }],
      confirmed_at: firstTime,
    });
    const [view] = getCurrentAnalysisInputs(partial);
    expect(view.status).toBe('partially_confirmed');
    expect(view.analysis_segments.map(segment => segment.segment_id)).toEqual(['headline-1']);
    expect(view.pending_segments.map(segment => segment.segment_id)).toEqual(['headline-2']);
    const complete = confirmInputSegments(partial, {
      input_id: inputId, expected_version: 2, confirmations: [{ segment_id: 'headline-2', text: '산뜻한 사용감' }],
      confirmed_at: nextTime,
    });
    expect(getCurrentAnalysisInputs(complete)[0]).toMatchObject({ input_version: 3, status: 'confirmed', pending_segments: [] });
    expect(getCurrentAnalysisInputs(initial)[0].analysis_segments).toEqual([]);
  });

  it.each(['needs_ocr', 'error'] as const)('%s 구간을 수동 확인하되 추출 성공으로 바꾸지 않는다', textStatus => {
    const segments = extractedSegments();
    segments[0].raw_text = '';
    segments[0].text_status = textStatus;
    const initial = withExtractedInput(segments);
    const updated = confirmInputSegments(initial, {
      input_id: inputId, expected_version: 1,
      confirmations: [{ segment_id: 'headline-1', text: '  사용자가 확인한 0.5%*\n*조건 별도  ' }], confirmed_at: firstTime,
    });
    expect(getCurrentAnalysisInputs(updated)[0].analysis_segments[0]).toMatchObject({
      raw_text: '', text_status: textStatus,
      confirmation: { status: 'confirmed', text: '  사용자가 확인한 0.5%*\n*조건 별도  ' },
    });
    expect(initial.ad_inputs[0].segments[0].confirmation.status).toBe('unconfirmed');
  });

  it('추출 구간이 없는 입력을 확인 완료로 간주하지 않는다', () => {
    const empty = withExtractedInput([]);
    expect(getCurrentAnalysisInputs(empty)).toMatchObject([{
      status: 'unconfirmed', analysis_segments: [], pending_segments: [],
    }]);
  });

  it('동일 문구 재확인은 버전·확인 시각을 유지하는 독립 복사본을 반환한다', () => {
    const original = createReviewFixture(now);
    const before = structuredClone(original);
    const unchanged = confirmInputSegments(original, {
      input_id: inputId, expected_version: 1,
      confirmations: [{ segment_id: 'headline-1', text: '120시간 보습' }], confirmed_at: nextTime,
    });
    expect(unchanged).toEqual(before);
    expect(unchanged).not.toBe(original);
    unchanged.ad_inputs[0].segments[0].raw_text = '반환값만 변경';
    expect(original).toEqual(before);
  });
});

describe('입력 버전·참조 경계', () => {
  it('배열 순서가 아닌 입력별 최대 버전을 고르고 다른 입력을 격리한다', () => {
    const initial = appendDirectInput(withExtractedInput(), { input_id: anotherInputId, text: '별도 입력' });
    const updated = confirmInputSegments(initial, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }],
      confirmed_at: firstTime,
    });
    updated.ad_inputs.reverse();
    const views = getCurrentAnalysisInputs(updated);
    expect(views).toHaveLength(2);
    expect(views.find(view => view.input_id === inputId)).toMatchObject({ input_version: 2, status: 'partially_confirmed' });
    expect(views.find(view => view.input_id === anotherInputId)).toMatchObject({ input_version: 1, status: 'unconfirmed' });
    const later = confirmInputSegments(updated, {
      input_id: anotherInputId, expected_version: 1, confirmations: [{ segment_id: 'text', text: '別の入力 💧' }],
      confirmed_at: nextTime,
    });
    expect(getCurrentAnalysisInputs(later).find(view => view.input_id === inputId))
      .toEqual(views.find(view => view.input_id === inputId));
  });

  it('분석 목록의 원문·확인 문구·좌표·출처를 수정해도 신청 이력이 바뀌지 않는다', () => {
    const review = withExtractedInput();
    const partial = confirmInputSegments(review, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-1', text: '120시간 보습' }],
      confirmed_at: firstTime,
    });
    const before = structuredClone(partial);
    const [view] = getCurrentAnalysisInputs(partial);
    view.analysis_segments[0].confirmation.text = '화면에서 임의 변경';
    view.analysis_segments[0].location!.x = 0.5;
    view.pending_segments[0].raw_text = '화면에서 임의 변경';
    if (view.source.kind === 'file') view.source.file_id = anotherInputId;
    expect(partial).toEqual(before);
  });

  it('중복 입력 ID와 잘못된 광고 파일을 거부한다', () => {
    const review = createReviewFixture(now);
    expect(() => appendDirectInput(review, { input_id: inputId, text: '중복' })).toThrow();
    expect(() => appendExtractedInput(review, {
      input_id: inputId, file_id: review.attachments[0].file_id, segments: extractedSegments(),
    })).toThrow();
    expect(() => appendDirectInput(emptyReview(), { input_id: 'not-a-uuid', text: '잘못된 ID' })).toThrow();
    for (const fileId of [anotherInputId, review.attachments[1].file_id]) {
      expect(() => appendExtractedInput(emptyReview(), {
        input_id: inputId, file_id: fileId, segments: extractedSegments(),
      })).toThrow();
    }
  });

  it('빈 직접 입력과 성공으로 표시한 빈 추출 원문은 거부한다', () => {
    for (const text of ['', ' \n\t']) {
      expect(() => appendDirectInput(emptyReview(), { input_id: inputId, text })).toThrow();
      const segments = extractedSegments();
      segments[0].raw_text = text;
      expect(() => withExtractedInput(segments)).toThrow();
    }
  });

  it('알 수 없는 입력·구간, 빈 변경 목록, 중복 확인, 빈 문구를 원본 변경 없이 거부한다', () => {
    const review = withExtractedInput();
    const before = structuredClone(review);
    const options = { input_id: inputId, expected_version: 1, confirmed_at: firstTime };
    const invalid = [
      { ...options, input_id: anotherInputId, confirmations: [{ segment_id: 'headline-1', text: '문구' }] },
      { ...options, confirmations: [{ segment_id: 'missing', text: '문구' }] },
      { ...options, confirmations: [] },
      { ...options, confirmations: [{ segment_id: 'headline-1', text: '첫 번째' }, { segment_id: 'headline-1', text: '두 번째' }] },
      { ...options, confirmations: [{ segment_id: 'headline-1', text: ' \n\t' }] },
    ];
    for (const option of invalid) {
      expect(() => confirmInputSegments(review, option)).toThrow();
      expect(review).toEqual(before);
    }
  });

  it('과거 버전 화면에서 온 수정 요청을 적용하지 않는다', () => {
    const initial = withExtractedInput();
    const updated = confirmInputSegments(initial, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }],
      confirmed_at: firstTime,
    });
    const before = structuredClone(updated);
    expect(() => confirmInputSegments(updated, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-2', text: '오래된 화면 수정' }],
      confirmed_at: nextTime,
    })).toThrow();
    expect(updated).toEqual(before);
  });

  it('유효하지 않은 시각·신청 이전·기존 확인 이전 시각을 거부한다', () => {
    const original = withExtractedInput();
    const updated = confirmInputSegments(original, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }],
      confirmed_at: nextTime,
    });
    for (const time of ['not-a-date', '2026-02-30T00:00:00.000Z', '2026-12-07T23:59:59.000Z', firstTime]) {
      expect(() => confirmInputSegments(updated, {
        input_id: inputId, expected_version: 2, confirmations: [{ segment_id: 'headline-2', text: '산뜻한 사용감' }],
        confirmed_at: time,
      })).toThrow();
    }
  });

  it('현재 버전에서 빠진 과거 확인 시각도 역행할 수 없다', () => {
    const review = withExtractedInput();
    review.ad_inputs[0].segments[1].confirmation = { status: 'confirmed', text: '과거 확인 문구', confirmed_at: nextTime };
    const latest = structuredClone(review.ad_inputs[0]);
    latest.version = 2;
    latest.segments[1].confirmation = { status: 'unconfirmed' };
    review.ad_inputs.push(latest);
    expect(() => confirmInputSegments(review, {
      input_id: inputId, expected_version: 2, confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }],
      confirmed_at: firstTime,
    })).toThrow();
  });

  it('안전한 정수 범위를 넘는 입력 버전은 생성하지 않는다', () => {
    const review = withExtractedInput();
    review.ad_inputs[0].version = Number.MAX_SAFE_INTEGER;
    const before = structuredClone(review);
    expect(() => confirmInputSegments(review, {
      input_id: inputId, expected_version: Number.MAX_SAFE_INTEGER,
      confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }], confirmed_at: firstTime,
    })).toThrow();
    expect(review).toEqual(before);
  });

  it('입력 수정 후 과거 결과를 보존하면서 재검사 필요를 구분한다', () => {
    const original = createReviewFixture(now);
    expect(getReviewFreshness(original, original.results[0])).toEqual({ status: 'current', current_input_version: 1 });
    expect(assertCurrentClaim(original, original.claims[0].claim_id)).toEqual(original.claims[0]);
    const updated = confirmInputSegments(original, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }],
      confirmed_at: firstTime,
    });
    expect(updated.results).toEqual(original.results);
    expect(getReviewFreshness(updated, original.results[0])).toEqual({ status: 'needs_recheck', current_input_version: 2 });
    expect(() => assertCurrentClaim(updated, original.claims[0].claim_id)).toThrow();
  });

  it('다른 신청·누락된 주장·잘못된 주장 버전 참조는 최신성으로 판정하지 않는다', () => {
    const review = createReviewFixture(now);
    const ref = review.results[0];
    for (const invalid of [
      { ...ref, request_id: anotherInputId },
      { ...ref, claim_id: anotherInputId },
      { ...ref, input_version: 2 },
    ]) expect(() => getReviewFreshness(review, invalid)).toThrow();
    expect(() => assertCurrentClaim(review, anotherInputId)).toThrow();
  });
});
