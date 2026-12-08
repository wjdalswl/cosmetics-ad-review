import {
  validateReviewCase, type AdInput, type AdSegment, type Claim, type ReviewCase,
} from '../shared/contracts/review-models';

export type ConfirmedAdSegment = AdSegment & {
  confirmation: Extract<AdSegment['confirmation'], { status: 'confirmed' }>;
};

/** A의 입력 준비 상태입니다. B의 판정 상태나 신청 전체 완료 여부가 아닙니다. */
export interface AnalysisInputState {
  request_id: string;
  input_id: string;
  input_version: number;
  source: AdInput['source'];
  status: 'unconfirmed' | 'partially_confirmed' | 'confirmed';
  analysis_segments: ConfirmedAdSegment[];
  pending_segments: AdSegment[];
}

export interface ReviewInputReference {
  request_id: string;
  claim_id: string;
  input_version: number;
}

export interface ReviewFreshness {
  status: 'current' | 'needs_recheck';
  current_input_version: number;
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`AdInput: ${message}`);
}

function nonempty(value: string, field: string): void {
  ensure(typeof value === 'string' && value.trim().length > 0, `${field}: 빈 문구는 사용할 수 없습니다.`);
}

function latestInputs(review: ReviewCase): Map<string, AdInput> {
  const latest = new Map<string, AdInput>();
  for (const input of review.ad_inputs) {
    const previous = latest.get(input.input_id);
    if (!previous || input.version > previous.version) latest.set(input.input_id, input);
  }
  return latest;
}

function appendInput(review: ReviewCase, input: AdInput): ReviewCase {
  validateReviewCase(review);
  ensure(!review.ad_inputs.some(item => item.input_id === input.input_id), '이미 존재하는 광고 입력입니다.');
  const next = structuredClone(review);
  next.ad_inputs.push(structuredClone(input));
  validateReviewCase(next);
  return next;
}

/** 직접 입력도 명시적으로 확인한 뒤 분석합니다. 원문 공백·숫자·각주를 정리하지 않습니다. */
export function appendDirectInput(
  review: ReviewCase, input: { input_id: string; text: string; segment_id?: string },
): ReviewCase {
  nonempty(input.text, 'text');
  return appendInput(review, {
    request_id: review.application.request_id, input_id: input.input_id, version: 1,
    source: { kind: 'direct' },
    segments: [{
      segment_id: input.segment_id ?? 'text', raw_text: input.text,
      page: null, location: null, text_status: 'available', confirmation: { status: 'unconfirmed' },
    }],
  });
}

/** 이미 추출된 구간을 받습니다. 파일 읽기·OCR·저장을 실행하지 않습니다. */
export function appendExtractedInput(
  review: ReviewCase,
  input: { input_id: string; file_id: string; segments: Array<Omit<AdSegment, 'confirmation'>> },
): ReviewCase {
  for (const segment of input.segments) {
    ensure(typeof segment.raw_text === 'string', 'raw_text: 추출 원문 문자열이 필요합니다.');
    ensure(['available', 'needs_ocr', 'error'].includes(segment.text_status), '알 수 없는 추출 상태입니다.');
    if (segment.text_status === 'available') nonempty(segment.raw_text, 'raw_text');
  }
  return appendInput(review, {
    request_id: review.application.request_id, input_id: input.input_id, version: 1,
    source: { kind: 'file', file_id: input.file_id },
    // 전달 객체에 확인 정보가 있더라도 이 진입점에서는 자동 확인하지 않습니다.
    segments: input.segments.map(segment => ({ ...segment, confirmation: { status: 'unconfirmed' } })),
  });
}

/**
 * 확인·수정을 하나의 새 버전으로 추가합니다. 호출자는 최신 저장 상태를 전달해야 하며,
 * 저장 계층에서 expected_version 비교와 저장을 원자적으로 처리해야 합니다.
 */
export function confirmInputSegments(
  review: ReviewCase,
  edit: {
    input_id: string;
    expected_version: number;
    confirmations: Array<{ segment_id: string; text: string }>;
    confirmed_at: string;
  },
): ReviewCase {
  validateReviewCase(review);
  const current = latestInputs(review).get(edit.input_id);
  ensure(current, '광고 입력을 찾지 못했습니다.');
  ensure(edit.expected_version === current.version, '입력 버전이 변경되었습니다. 최신 문구를 다시 확인하세요.');
  ensure(edit.confirmations.length > 0, '확인할 문구가 필요합니다.');
  const time = Date.parse(edit.confirmed_at);
  ensure(Number.isFinite(time) && new Date(time).toISOString() === edit.confirmed_at,
    'confirmed_at: 유효한 UTC ISO 시각이 필요합니다.');
  ensure(time >= Date.parse(review.application.created_at), '확인 시각은 신청 생성 이전일 수 없습니다.');
  for (const input of review.ad_inputs.filter(item => item.input_id === current.input_id)) {
    for (const segment of input.segments) {
      if (segment.confirmation.status === 'confirmed') {
        ensure(time >= Date.parse(segment.confirmation.confirmed_at), '확인 시각은 이전 확인 시각보다 빠를 수 없습니다.');
      }
    }
  }
  const changes = new Map<string, string>();
  for (const confirmation of edit.confirmations) {
    ensure(!changes.has(confirmation.segment_id), '같은 구간을 중복 확인할 수 없습니다.');
    ensure(current.segments.some(segment => segment.segment_id === confirmation.segment_id),
      '확인할 입력 구간을 찾지 못했습니다.');
    nonempty(confirmation.text, 'confirmation.text');
    changes.set(confirmation.segment_id, confirmation.text);
  }

  const updated = structuredClone(current);
  let changed = false;
  for (const segment of updated.segments) {
    const text = changes.get(segment.segment_id);
    if (text === undefined || (segment.confirmation.status === 'confirmed' && segment.confirmation.text === text)) continue;
    segment.confirmation = { status: 'confirmed', text, confirmed_at: edit.confirmed_at };
    changed = true;
  }
  const next = structuredClone(review);
  // 같은 문구의 재전송은 새 버전이나 불필요한 재검토를 만들지 않습니다.
  if (!changed) return next;
  ensure(Number.isSafeInteger(current.version + 1), '입력 버전의 안전한 정수 범위를 초과했습니다.');
  updated.version += 1;
  next.ad_inputs.push(updated);
  validateReviewCase(next);
  return next;
}

/** 최신 버전만 대상으로 분석할 구간과 남은 미확인 구간을 함께 제공합니다. */
export function getCurrentAnalysisInputs(review: ReviewCase): AnalysisInputState[] {
  validateReviewCase(review);
  return [...latestInputs(review).values()].map(input => {
    const snapshot = structuredClone(input);
    const analysisSegments = snapshot.segments.filter(
      (segment): segment is ConfirmedAdSegment => segment.confirmation.status === 'confirmed',
    );
    const pendingSegments = snapshot.segments.filter(segment => segment.confirmation.status === 'unconfirmed');
    return {
      request_id: snapshot.request_id, input_id: snapshot.input_id, input_version: snapshot.version,
      source: snapshot.source,
      status: analysisSegments.length === 0 ? 'unconfirmed'
        : pendingSegments.length > 0 ? 'partially_confirmed' : 'confirmed',
      analysis_segments: analysisSegments, pending_segments: pendingSegments,
    };
  });
}

function findClaim(review: ReviewCase, claimId: string): Claim {
  const claim = review.claims.find(item => item.claim_id === claimId);
  ensure(claim, '현재 신청에서 광고 주장을 찾지 못했습니다.');
  return claim;
}

/**
 * 저장 결과와 비동기 ClaimReviewView 모두에 사용합니다. await 이후의 최신 ReviewCase로
 * 다시 계산해야 수정 중 도착한 과거 응답을 현재 결과로 표시하지 않을 수 있습니다.
 */
export function getReviewFreshness(review: ReviewCase, reference: ReviewInputReference): ReviewFreshness {
  validateReviewCase(review);
  ensure(reference.request_id === review.application.request_id, '다른 신청의 검토 결과입니다.');
  const claim = findClaim(review, reference.claim_id);
  ensure(reference.input_version === claim.input_version, '검토 결과와 주장의 입력 버전이 다릅니다.');
  const current = latestInputs(review).get(claim.input_id)!;
  return {
    status: current.version === reference.input_version ? 'current' : 'needs_recheck',
    current_input_version: current.version,
  };
}

/** B로 보내기 전에 과거 입력 버전의 주장을 차단하는 A 전용 검사입니다. */
export function assertCurrentClaim(review: ReviewCase, claimId: string): Claim {
  const claim = findClaim(review, claimId);
  const freshness = getReviewFreshness(review, claim);
  ensure(freshness.status === 'current', '광고 문구가 변경되어 재검토가 필요합니다. 최신 입력에서 주장을 준비하세요.');
  return structuredClone(claim);
}
