import { expect, it } from 'vitest';
import requestExample from '../src/shared/contracts/evidence-request.example.json';
import searchExample from '../src/shared/contracts/regulation-search-response.example.json';
import evidenceExample from '../src/shared/contracts/evidence-response.example.json';
import { createReviewFixture } from '../src/ad-review/review-fixture';
import { createBClient } from '../src/ad-review/b-client';
import { BTransportError } from '../src/ad-review/b-transport';
import { createClaimRequest, createPendingClaimReview, runClaimReview } from '../src/ad-review/review-flow';

const now = new Date('2026-12-08T12:00:00.000Z');

it('projects only agreed request fields from confirmed OCR text and preserves original OCR separately', () => {
  const review = createReviewFixture(now);
  const request = createClaimRequest(review, review.claims[0].claim_id, now);
  expect(request).toEqual(requestExample);
  expect(review.ad_inputs[0].segments[0].raw_text).toBe('12O시간 보습');
  expect(request.claim_text).toBe('120시간 보습');
  expect(Object.keys(request).sort()).toEqual(['request_id', 'claim_id', 'claim_text', 'product', 'evidence_file_ids'].sort());
});

it('does not call B for unconfirmed, missing, non-PDF or expired evidence', async () => {
  const review = createReviewFixture(now);
  const claimId = review.claims[0].claim_id;
  review.ad_inputs[0].segments[0].confirmation = { status: 'unconfirmed' };
  expect(() => createClaimRequest(review, claimId, now)).toThrow();
  const expired = createReviewFixture(now);
  expect(() => createClaimRequest(expired, claimId, new Date('2026-12-15T12:00:00.000Z'))).toThrow(/보관 기간/);
  const nonPdf = createReviewFixture(now);
  nonPdf.attachments.find(file => file.purpose === 'evidence')!.mime_type = 'image/png';
  expect(() => createClaimRequest(nonPdf, claimId, now)).toThrow();
  const missing = createReviewFixture(now);
  missing.claims[0].evidence_file_ids = [];
  expect(() => createClaimRequest(missing, claimId, now)).toThrow();
});

it('provides an A processing state and a complete multi-claim mock flow without external calls', async () => {
  const review = createReviewFixture(now);
  const before = structuredClone(review);
  const client = createBClient({ mode: 'mock', scenario: 'supported' });
  const pending = createPendingClaimReview(review, review.claims[0].claim_id, client.mode, now);
  expect(pending.regulations.state).toBe('processing');
  expect(pending.evidence.state).toBe('processing');
  const views = await Promise.all(review.claims.map(claim => runClaimReview(review, claim.claim_id, client, {}, now)));
  expect(views.map(view => view.claim_id)).toEqual(review.claims.map(claim => claim.claim_id));
  for (const view of views) {
    expect(view.request_id).toBe(review.application.request_id);
    expect(view.input_version).toBe(1);
    expect(view.source).toBe('mock');
    expect(view.final_review).toBe('not_evaluated');
    expect(view.evidence).toMatchObject({ state: 'received', data: { status: 'supported', claim_id: view.claim_id } });
  }
  expect(review).toEqual(before);
});

it.each([
  ['no_results', '관련 규정을 찾지 못했습니다'],
  ['search_error', '규정 검색을 완료하지 못했습니다'],
] as const)('keeps %s distinct from an advertisement approval', async (scenario, label) => {
  const review = createReviewFixture(now);
  const view = await runClaimReview(review, review.claims[0].claim_id, createBClient({ mode: 'mock', scenario }), {}, now);
  expect(view.regulations).toMatchObject({ state: 'received', label });
  expect(view.final_review).toBe('not_evaluated');
});

it('retains readable-file comparisons when another file fails', async () => {
  const review = createReviewFixture(now);
  const view = await runClaimReview(review, review.claims[0].claim_id,
    createBClient({ mode: 'mock', scenario: 'file_read_error' }), {}, now);
  expect(view.regulations.state).toBe('received');
  expect(view.evidence).toMatchObject({ state: 'received', data: {
    status: 'error', reviewed_document_ids: [review.claims[0].evidence_file_ids[0]],
    comparisons: [{ field: 'product_identity' }], errors: [{ stage: 'file_read' }],
  } });
});

it('retains successful regulation results when the evidence transport fails', async () => {
  const review = createReviewFixture(now);
  const client = createBClient({ mode: 'live', transport: {
    async searchRegulations() { return searchExample; },
    async verifyEvidence() { throw new BTransportError('timeout', '응답 대기 시간이 초과되었습니다.'); },
  } });
  const view = await runClaimReview(review, review.claims[0].claim_id, client, {}, now);
  expect(view.source).toBe('live');
  expect(view.regulations).toMatchObject({ state: 'received', data: searchExample });
  expect(view.evidence).toMatchObject({ state: 'failed', kind: 'timeout' });
  expect(view.final_review).toBe('not_evaluated');
});

it('rejects a different claim response instead of attaching it to the current claim', async () => {
  const review = createReviewFixture(now);
  const client = createBClient({ mode: 'live', transport: {
    async searchRegulations() { return searchExample; },
    async verifyEvidence() { return { ...evidenceExample, claim_id: review.claims[1].claim_id }; },
  } });
  const view = await runClaimReview(review, review.claims[0].claim_id, client, {}, now);
  expect(view.evidence).toMatchObject({ state: 'failed', kind: 'invalid_response' });
});

it.each(['api_error', 'timeout'] as const)('keeps %s as an A call failure without adding a B status', async scenario => {
  const review = createReviewFixture(now);
  const view = await runClaimReview(review, review.claims[0].claim_id, createBClient({ mode: 'mock', scenario }), {}, now);
  expect(view.regulations).toMatchObject({ state: 'failed', kind: scenario === 'api_error' ? 'http' : 'timeout' });
  expect(view.evidence).toMatchObject({ state: 'failed', kind: scenario === 'api_error' ? 'http' : 'timeout' });
});
