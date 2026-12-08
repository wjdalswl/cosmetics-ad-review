import { describe, expect, it, vi } from 'vitest';
import { createBClient } from '../src/ad-review/b-client';
import { createMockResponses } from '../src/ad-review/b-mock';
import {
  appendDirectInput, confirmInputSegments, getCurrentAnalysisInputs, getReviewFreshness,
} from '../src/ad-review/input-state';
import { createReviewFixture } from '../src/ad-review/review-fixture';
import { createClaimRequest, createPendingClaimReview, runClaimReview } from '../src/ad-review/review-flow';
import type { ReviewCase } from '../src/shared/contracts/review-models';
import type { RegulationSearchRequest } from '../src/shared/contracts/types';

const now = new Date('2026-12-08T00:00:00.000Z');
const changedAt = '2026-12-08T00:01:00.000Z';
const newClaimId = 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61';

function changeFirstClaimText(review: ReviewCase): ReviewCase {
  return confirmInputSegments(review, {
    input_id: review.claims[0].input_id, expected_version: 1,
    confirmations: [{ segment_id: 'headline-1', text: '48시간 보습' }], confirmed_at: changedAt,
  });
}

/** 주장 추출기는 이번 범위 밖이므로 최신 확인 문구의 주장을 테스트에서 명시적으로 준비한다. */
function addLatestClaim(review: ReviewCase): ReviewCase {
  const next = structuredClone(review);
  const latest = getCurrentAnalysisInputs(next)[0];
  const segment = latest.analysis_segments[0];
  next.claims.push({
    ...structuredClone(createReviewFixture(now).claims[0]),
    claim_id: newClaimId, request_id: latest.request_id,
    input_id: latest.input_id, input_version: latest.input_version, segment_id: segment.segment_id,
    text: segment.confirmation.text,
    original_range: segment.raw_text.length === 0 ? null : { start: 0, end: segment.raw_text.length },
    confirmed_range: { start: 0, end: segment.confirmation.text.length },
  });
  return next;
}

describe('확인 문구에서 B 검토 요청까지', () => {
  it('확인 전 직접 입력을 분석하지 않고 확인 후에도 B의 기존 다섯 필드만 보낸다', async () => {
    const original = createReviewFixture(now);
    const inputId = original.ad_inputs[0].input_id;
    original.ad_inputs = [];
    original.claims = [];
    original.results = [];
    const text = '💧 보습 12.5%*\n*1일 2회 사용 시, 무조건 개선된다는 뜻 아님';
    const input = appendDirectInput(original, { input_id: inputId, text });
    expect(getCurrentAnalysisInputs(input)[0].analysis_segments).toEqual([]);
    expect(() => createClaimRequest(input, newClaimId, now)).toThrow();
    const confirmed = confirmInputSegments(input, {
      input_id: inputId, expected_version: 1, confirmations: [{ segment_id: 'text', text }], confirmed_at: changedAt,
    });
    const review = addLatestClaim(confirmed);
    const request = createClaimRequest(review, newClaimId, now);
    expect(Object.keys(request).sort()).toEqual(['claim_id', 'claim_text', 'evidence_file_ids', 'product', 'request_id']);
    expect(request.claim_text).toBe(text);
    expect(request.claim_id).toBe(newClaimId);
    expect(request.request_id).toBe(original.application.request_id);
    const view = await runClaimReview(review, newClaimId, createBClient({ mode: 'mock' }), {}, now);
    expect(view.input_version).toBe(2);
    expect(view.final_review).toBe('not_evaluated');
    expect(getReviewFreshness(review, view)).toEqual({ status: 'current', current_input_version: 2 });
  });

  it('문구 수정 뒤 과거 주장의 요청·대기 화면·B 실행을 모두 차단한다', async () => {
    const original = createReviewFixture(now);
    const claimId = original.claims[0].claim_id;
    const updated = changeFirstClaimText(original);
    const search = vi.fn(async (request: RegulationSearchRequest) => createMockResponses(request).regulations);
    const evidence = vi.fn(async (request: RegulationSearchRequest) => createMockResponses(request).evidence);
    const client = createBClient({ mode: 'live', transport: { searchRegulations: search, verifyEvidence: evidence } });
    expect(() => createClaimRequest(updated, claimId, now)).toThrow();
    expect(() => createPendingClaimReview(updated, claimId, client.mode, now)).toThrow();
    await expect(runClaimReview(updated, claimId, client, {}, now)).rejects.toThrow();
    expect(search).not.toHaveBeenCalled();
    expect(evidence).not.toHaveBeenCalled();
    expect(updated.results).toEqual(original.results);
  });

  it('최신 입력으로 준비한 새 주장을 전송하고 과거 문구·결과를 이력으로 보존한다', async () => {
    const original = createReviewFixture(now);
    const oldClaim = original.claims[0];
    const review = addLatestClaim(changeFirstClaimText(original));
    const sent: RegulationSearchRequest[] = [];
    const client = createBClient({ mode: 'live', transport: {
      async searchRegulations(request) {
        sent.push(structuredClone(request));
        return createMockResponses(request).regulations;
      },
      async verifyEvidence(request) {
        sent.push(structuredClone(request));
        return createMockResponses(request).evidence;
      },
    } });
    const view = await runClaimReview(review, newClaimId, client, {}, now);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[0]).toMatchObject({ request_id: original.application.request_id, claim_id: newClaimId, claim_text: '48시간 보습' });
    expect(Object.keys(sent[0]).sort()).toEqual(['claim_id', 'claim_text', 'evidence_file_ids', 'product', 'request_id']);
    expect(view.input_version).toBe(2);
    expect(getReviewFreshness(review, view)).toEqual({ status: 'current', current_input_version: 2 });
    expect(getReviewFreshness(review, original.results[0])).toEqual({ status: 'needs_recheck', current_input_version: 2 });
    expect(review.claims.find(claim => claim.claim_id === oldClaim.claim_id)).toEqual(oldClaim);
    expect(review.results).toEqual(original.results);
    expect(review.ad_inputs[0].segments[0].raw_text).toBe('12O시간 보습');
  });

  it('검토 대기 중 수정하면 늦게 도착한 응답을 최신 입력의 결과로 간주하지 않는다', async () => {
    const original = createReviewFixture(now);
    const before = structuredClone(original);
    const claimId = original.claims[0].claim_id;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const search = vi.fn(async (request: RegulationSearchRequest) => {
      await gate;
      return createMockResponses(request).regulations;
    });
    const evidence = vi.fn(async (request: RegulationSearchRequest) => {
      await gate;
      return createMockResponses(request).evidence;
    });
    const client = createBClient({ mode: 'live', transport: { searchRegulations: search, verifyEvidence: evidence } });
    const pending = createPendingClaimReview(original, claimId, client.mode, now);
    const running = runClaimReview(original, claimId, client, {}, now);
    expect(search).toHaveBeenCalledTimes(1);
    expect(evidence).toHaveBeenCalledTimes(1);
    const updated = changeFirstClaimText(original);
    expect(getReviewFreshness(updated, pending)).toEqual({ status: 'needs_recheck', current_input_version: 2 });
    release();
    const completed = await running;
    expect(completed.regulations.state).toBe('received');
    expect(completed.evidence.state).toBe('received');
    expect(completed.input_version).toBe(1);
    expect(getReviewFreshness(updated, completed)).toEqual({ status: 'needs_recheck', current_input_version: 2 });
    expect(getReviewFreshness(original, completed)).toEqual({ status: 'current', current_input_version: 1 });
    expect(original).toEqual(before);
    expect(updated.results).toEqual(before.results);
  });

  it('다른 광고 입력만 수정했을 때 현재 주장의 검토를 오래된 결과로 바꾸지 않는다', async () => {
    const original = createReviewFixture(now);
    const secondInputId = 'f58c41e2-9ea1-4c28-88af-2aebc95c8f61';
    const combined = appendDirectInput(original, { input_id: secondInputId, text: '별도 광고 문구' });
    const updated = confirmInputSegments(combined, {
      input_id: secondInputId, expected_version: 1, confirmations: [{ segment_id: 'text', text: '별도 광고 수정' }],
      confirmed_at: changedAt,
    });
    const view = await runClaimReview(updated, original.claims[0].claim_id, createBClient({ mode: 'mock' }), {}, now);
    expect(getReviewFreshness(updated, view)).toEqual({ status: 'current', current_input_version: 1 });
    expect(createClaimRequest(updated, original.claims[0].claim_id, now).claim_text).toBe('120시간 보습');
  });
});
