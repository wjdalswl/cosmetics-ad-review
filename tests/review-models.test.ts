import { describe, expect, it } from 'vitest';
import { createReviewFixture } from '../src/ad-review/review-fixture';
import { validateReviewCase, type ReviewCase } from '../src/shared/contracts/review-models';
import { validateRegulationSearchRequest } from '../src/shared/contracts/types';
import requestExample from '../src/shared/contracts/evidence-request.example.json';

const now = new Date('2026-12-08T00:00:00.000Z');
const otherId = 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61';

function withRecheck(): ReviewCase {
  const review = createReviewFixture(now);
  const nextInput = structuredClone(review.ad_inputs[0]);
  nextInput.version = 2;
  nextInput.segments[0].confirmation = { status: 'confirmed', text: '보습', confirmed_at: now.toISOString() };
  review.ad_inputs.push(nextInput);
  const nextClaim = structuredClone(review.claims[0]);
  nextClaim.claim_id = otherId;
  nextClaim.input_version = 2;
  nextClaim.text = '보습';
  nextClaim.confirmed_range = { start: 0, end: 2 };
  review.claims.push(nextClaim);
  const nextResult = structuredClone(review.results[0]);
  nextResult.result_id = 'f58c41e2-9ea1-4c28-88af-2aebc95c8f61';
  nextResult.claim_id = nextClaim.claim_id;
  nextResult.input_version = 2;
  nextResult.recheck_of_result_id = review.results[0].result_id;
  review.results.push(nextResult);
  review.results[0].revisions.push({
    text: '보습', reason: '버전 연결 검사용 사용자 수정 예시이며 적합성 검토는 수행하지 않았습니다.',
    applied_to: { input_id: nextInput.input_id, input_version: 2, segment_id: 'headline-1', range: { start: 0, end: 2 } },
  });
  return review;
}

describe('A 내부 신청·파일·주장·결과 모델', () => {
  it('독립된 합성 신청을 만들고 기존 B 요청 양식과 UUID를 유지한다', () => {
    const review = createReviewFixture(now);
    const before = structuredClone(review);
    validateReviewCase(review);
    expect(review).toEqual(before);
    const claim = review.claims[0];
    const request = validateRegulationSearchRequest({
      request_id: review.application.request_id, claim_id: claim.claim_id, claim_text: claim.text,
      product: review.application.product, evidence_file_ids: claim.evidence_file_ids,
    });
    expect(request).toEqual(requestExample);
    expect(new Set(review.claims.map(item => item.claim_id)).size).toBe(2);
    expect(review.results.every(result => result.state === 'not_checked' && result.severity === null)).toBe(true);
    review.claims[0].evidence_file_ids.pop();
    expect(createReviewFixture(now).claims[0].evidence_file_ids).toHaveLength(2);
    expect(review.attachments[1].expires_at).toBe('2026-12-15T00:00:00.000Z');
  });

  it.each(['attachment', 'input', 'claim', 'result'])('다른 신청의 %s 연결을 거부한다', kind => {
    const review = createReviewFixture(now);
    const target = kind === 'attachment' ? review.attachments[0] : kind === 'input' ? review.ad_inputs[0]
      : kind === 'claim' ? review.claims[0] : review.results[0];
    target.request_id = otherId;
    expect(() => validateReviewCase(review)).toThrow('다른 신청');
  });

  it('중복 파일·입력 버전·주장·결과 식별자를 거부한다', () => {
    for (const key of ['attachments', 'ad_inputs', 'claims', 'results'] as const) {
      const review = createReviewFixture(now);
      const values = review[key];
      // 배열별 동종 첫 원소를 복제하여 각 그래프 식별자 충돌을 만든다.
      if (key === 'attachments') review.attachments.push(structuredClone(review.attachments[0]));
      if (key === 'ad_inputs') review.ad_inputs.push(structuredClone(review.ad_inputs[0]));
      if (key === 'claims') review.claims.push(structuredClone(review.claims[0]));
      if (key === 'results') review.results.push(structuredClone(review.results[0]));
      expect(values.length).toBeGreaterThan(1);
      expect(() => validateReviewCase(review)).toThrow('중복');
    }
  });

  it('광고 원본과 증빙의 용도를 뒤섞거나 누락한 파일을 참조할 수 없다', () => {
    const missing = createReviewFixture(now);
    missing.claims[0].evidence_file_ids = [otherId];
    expect(() => validateReviewCase(missing)).toThrow('claim.evidence_file_ids');
    const wrongPurpose = createReviewFixture(now);
    wrongPurpose.claims[0].evidence_file_ids = [wrongPurpose.attachments[0].file_id];
    expect(() => validateReviewCase(wrongPurpose)).toThrow('claim.evidence_file_ids');
    const wrongSource = createReviewFixture(now);
    wrongSource.ad_inputs[0].source = { kind: 'file', file_id: wrongSource.attachments[1].file_id };
    expect(() => validateReviewCase(wrongSource)).toThrow('ad_input.source');
  });

  it('미저장 광고의 추출 문구와 다른 신청 경로의 저장 참조를 거부한다', () => {
    const pending = createReviewFixture(now);
    pending.attachments[0] = {
      ...pending.attachments[0], upload_status: 'uploading', storage: null, expires_at: null, error: null,
    };
    expect(() => validateReviewCase(pending)).toThrow('ad_input.source');
    const wrongKey = createReviewFixture(now);
    const file = wrongKey.attachments[1];
    if (file.storage) file.storage.key = `evidence/${otherId}/${file.file_id}.pdf`;
    expect(() => validateReviewCase(wrongKey)).toThrow('attachment.storage');
  });

  it('직접 입력은 페이지 좌표 없이 같은 주장 계약을 사용한다', () => {
    const review = createReviewFixture(now);
    review.ad_inputs[0].source = { kind: 'direct' };
    review.ad_inputs[0].segments.forEach(segment => { segment.page = null; segment.location = null; });
    expect(() => validateReviewCase(review)).not.toThrow();
    review.ad_inputs[0].segments[0].page = 1;
    expect(() => validateReviewCase(review)).toThrow('직접 입력');
  });

  it('OCR 원문과 확인 문구를 보존하고 UTF-16 위치로 주장을 추적한다', () => {
    const review = createReviewFixture(now);
    const segment = review.ad_inputs[0].segments[0];
    segment.raw_text = '💧12O시간 보습';
    segment.confirmation = { status: 'confirmed', text: '💧120시간 보습', confirmed_at: now.toISOString() };
    review.claims[0].original_range = { start: 2, end: segment.raw_text.length };
    review.claims[0].confirmed_range = { start: 2, end: segment.confirmation.text.length };
    expect(() => validateReviewCase(review)).not.toThrow();
    expect(segment.raw_text).toContain('12O');
    review.claims[0].confirmed_range.start = 0;
    expect(() => validateReviewCase(review)).toThrow('claim.text');
  });

  it('원문/확인 문구 범위 초과와 아직 확인하지 않은 주장을 거부한다', () => {
    for (const field of ['original_range', 'confirmed_range'] as const) {
      const review = createReviewFixture(now);
      review.claims[0][field] = { start: 0, end: 999 };
      expect(() => validateReviewCase(review)).toThrow(field);
    }
    const unconfirmed = createReviewFixture(now);
    unconfirmed.ad_inputs[0].segments[0].confirmation = { status: 'unconfirmed' };
    expect(() => validateReviewCase(unconfirmed)).toThrow('사용자 확인 문구');
    const inserted = createReviewFixture(now);
    inserted.claims[0].original_range = null;
    expect(() => validateReviewCase(inserted)).not.toThrow();
  });

  it('존재하지 않는 광고 입력과 오래된 결과 버전을 거부한다', () => {
    const missing = createReviewFixture(now);
    missing.claims[0].input_id = otherId;
    expect(() => validateReviewCase(missing)).toThrow('광고 입력/버전');
    const stale = createReviewFixture(now);
    stale.results[0].input_version = 2;
    expect(() => validateReviewCase(stale)).toThrow('result.input_version');
  });

  it('B 응답 연결에서 다른 주장·입력 버전을 거부한다', () => {
    const review = createReviewFixture(now);
    const result = review.results[0];
    result.response_refs = [{
      kind: 'regulation_search', request_id: result.request_id, claim_id: result.claim_id,
      input_version: result.input_version, source: 'mock',
    }];
    expect(() => validateReviewCase(review)).not.toThrow();
    result.response_refs[0].claim_id = review.claims[1].claim_id;
    expect(() => validateReviewCase(review)).toThrow('result.response_refs');
    result.response_refs[0].claim_id = result.claim_id;
    result.response_refs[0].input_version = 2;
    expect(() => validateReviewCase(review)).toThrow('result.response_refs');
  });

  it('주장에 연결하지 않은 증빙 인용과 잘못된 페이지를 거부한다', () => {
    const review = createReviewFixture(now);
    review.results[0].citations = [{ kind: 'evidence', file_id: otherId, page: 1, quote: '합성 인용' }];
    expect(() => validateReviewCase(review)).toThrow('result.citation.file_id');
    review.results[0].citations = [{ kind: 'evidence', file_id: review.claims[0].evidence_file_ids[0], page: 0, quote: '합성 인용' }];
    expect(() => validateReviewCase(review)).toThrow('result.citation.page');
  });

  it('수정 적용 위치와 새 주장·결과를 이전 입력 버전에 연결한다', () => {
    const review = withRecheck();
    expect(() => validateReviewCase(review)).not.toThrow();
    expect(review.results[2].recheck_of_result_id).toBe(review.results[0].result_id);
    expect(review.claims[2].claim_id).not.toBe(review.claims[0].claim_id);
    expect(review.claims[0].text).toBe('120시간 보습');
    expect(review.claims[2].text).toBe('보습');
    review.results[0].revisions[0].text = '새 효능';
    expect(() => validateReviewCase(review)).toThrow('result.revision.text');
  });

  it('재검사의 누락·자기 참조와 과거 입력으로의 수정 적용을 거부한다', () => {
    const missing = withRecheck();
    missing.results[2].recheck_of_result_id = otherId;
    expect(() => validateReviewCase(missing)).toThrow('이전 검토 결과');
    const cyclic = withRecheck();
    cyclic.results[2].recheck_of_result_id = cyclic.results[2].result_id;
    expect(() => validateReviewCase(cyclic)).toThrow('이전 버전');
    const stale = withRecheck();
    stale.results[0].revisions[0].applied_to!.input_version = 1;
    expect(() => validateReviewCase(stale)).toThrow('이후 버전');
  });

  it('파일 만료 이력은 보존하지만 잘못된 날짜와 음수 위치를 거부한다', () => {
    const review = createReviewFixture(now);
    const file = review.attachments[1];
    if (file.upload_status === 'uploaded') file.upload_status = 'expired';
    expect(() => validateReviewCase(review)).not.toThrow();
    review.results[0].rules_as_of = '2026-02-30';
    expect(() => validateReviewCase(review)).toThrow('rules_as_of');
    review.results[0].rules_as_of = null;
    review.ad_inputs[0].segments[0].location!.x = -1;
    expect(() => validateReviewCase(review)).toThrow('location');
  });
});
