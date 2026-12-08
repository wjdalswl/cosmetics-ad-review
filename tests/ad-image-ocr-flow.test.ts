import { describe, expect, it, vi } from 'vitest';
import { appendAdImageOcrResult, runAdImageOcr } from '../src/ad-review/ad-image-ocr';
import { createBClient } from '../src/ad-review/b-client';
import { createMockResponses } from '../src/ad-review/b-mock';
import { createHttpBTransport } from '../src/ad-review/b-transport';
import { confirmInputSegments, getCurrentAnalysisInputs, getReviewFreshness } from '../src/ad-review/input-state';
import { createClaimRequest, runClaimReview } from '../src/ad-review/review-flow';
import { validateReviewCase, type ReviewCase } from '../src/shared/contracts/review-models';
import type { RegulationSearchRequest } from '../src/shared/contracts/types';
import { createAdImageOcrFixture } from './helpers/ad-image-ocr-fixture';

const now = new Date('2026-12-09T00:02:00.000Z');
const confirmedAt = '2026-12-09T00:01:00.000Z';
const changedAt = '2026-12-09T00:03:00.000Z';
const claimIds = ['b58c41e2-9ea1-4c28-88af-2aebc95c8f61', 'c58c41e2-9ea1-4c28-88af-2aebc95c8f61'];
const regulationUrl = 'https://b.example.test/regulations';
const evidenceUrl = 'https://b.example.test/evidence';
const accessToken = 'synthetic-evidence-context-only-token';

async function prepareOcrInput() {
  const fixture = createAdImageOcrFixture();
  const before = structuredClone(fixture.review);
  const recognize = vi.fn(async () => structuredClone(fixture.response));
  const result = await runAdImageOcr(fixture.review, fixture.input, { mode: 'mock', recognize });
  expect(result).toMatchObject({ status: 'extracted', source: 'mock' });
  if (result.status === 'failed') throw new Error('합성 OCR 연결부 준비 실패');
  const unconfirmed = appendAdImageOcrResult(fixture.review, result);
  expect(recognize).toHaveBeenCalledTimes(1);
  expect(fixture.review).toEqual(before);
  return { fixture, unconfirmed };
}

/**
 * 주장 추출기는 아직 구현하지 않았습니다. 알려진 두 합성 구간 전체를 주장으로 삼는
 * 수동 테스트 자료이며 실제 OCR 결과에서 주장을 추출하는 제품 함수가 아닙니다.
 */
function prepareTwoManualClaims(review: ReviewCase): ReviewCase {
  const next = structuredClone(review);
  const input = next.ad_inputs.at(-1)!;
  const evidenceIds = next.attachments.filter(file => file.purpose === 'evidence').map(file => file.file_id);
  next.claims = claimIds.map((claimId, index) => {
    const segment = input.segments[index];
    if (segment.confirmation.status !== 'confirmed') throw new Error('수동 주장 자료도 확인 문구가 필요합니다.');
    return {
      claim_id: claimId, request_id: next.application.request_id,
      input_id: input.input_id, input_version: input.version, segment_id: segment.segment_id,
      text: segment.confirmation.text,
      original_range: { start: 0, end: segment.raw_text.length },
      confirmed_range: { start: 0, end: segment.confirmation.text.length },
      rule_ids: [], check_items: [], required_evidence_types: [], evidence_file_ids: [...evidenceIds],
    };
  });
  validateReviewCase(next);
  return next;
}

function confirmFixture(unconfirmed: ReviewCase): ReviewCase {
  const input = unconfirmed.ad_inputs[0];
  return confirmInputSegments(unconfirmed, {
    input_id: input.input_id, expected_version: 1, confirmed_at: confirmedAt,
    confirmations: [
      { segment_id: 'ocr-1', text: '120시간 보습' },
      { segment_id: 'ocr-2', text: input.segments[1].raw_text },
    ],
  });
}

interface CapturedRequest {
  url: string;
  init: RequestInit;
  body: RegulationSearchRequest;
}

function httpTestClient(options: {
  fail?: (call: CapturedRequest) => boolean;
  waitFor?: Promise<void>;
} = {}) {
  const calls: CapturedRequest[] = [];
  // mode: live는 기존 HTTP 어댑터 선택만을 뜻합니다. 이 주입 fetcher는 외부에 요청하지 않습니다.
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const call = { url, init, body: JSON.parse(init.body as string) as RegulationSearchRequest };
    calls.push(call);
    if (options.waitFor) await options.waitFor;
    if (options.fail?.(call)) return new Response(`합성 비공개 오류 ${accessToken}`, { status: 503 });
    const responses = createMockResponses(call.body, 'supported');
    return Response.json(url === evidenceUrl ? responses.evidence : responses.regulations);
  });
  const client = createBClient({ mode: 'live', transport: createHttpBTransport({
    regulationUrl, evidenceUrl, fetcher: fetcher as typeof fetch,
    serviceHeaders: { Authorization: 'Bearer synthetic-b-service-key' },
  }) });
  return { client, calls, fetcher };
}

function expectFourExistingRequests(calls: CapturedRequest[], review: ReviewCase) {
  expect(calls).toHaveLength(4);
  for (const claim of review.claims) {
    const pair = calls.filter(call => call.body.claim_id === claim.claim_id);
    expect(pair.map(call => call.url).sort()).toEqual([regulationUrl, evidenceUrl].sort());
    for (const call of pair) {
      expect(Object.keys(call.body).sort()).toEqual(['claim_id', 'claim_text', 'evidence_file_ids', 'product', 'request_id']);
      expect(call.body).toEqual({
        request_id: review.application.request_id, claim_id: claim.claim_id,
        // 기존 B 요청 검증기의 정규화입니다. OCR/확인 문구의 원본에는 trim을 적용하지 않습니다.
        claim_text: claim.text.trim(), product: review.application.product,
        evidence_file_ids: claim.evidence_file_ids,
      });
      expect(call.init.method).toBe('POST');
      expect(call.init.redirect).toBe('error');
      const headers = new Headers(call.init.headers);
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(headers.get('Authorization')).toBe('Bearer synthetic-b-service-key');
      expect(headers.get('X-Evidence-Access-Token')).toBe(call.url === evidenceUrl ? accessToken : null);
      expect(call.init.body).not.toContain(accessToken);
    }
  }
}

describe('합성 OCR → 사용자 확인 → 수동 주장 2개 → 기존 B HTTP 어댑터', () => {
  it('미확인 구간을 B로 보내지 않고 확인 후 두 주장마다 기존 요청을 각각 두 번 직렬화한다', async () => {
    const { fixture, unconfirmed } = await prepareOcrInput();
    const { client, calls, fetcher } = httpTestClient();
    expect(getCurrentAnalysisInputs(unconfirmed)).toMatchObject([{
      input_version: 1, status: 'unconfirmed', analysis_segments: [],
    }]);
    expect(unconfirmed.ad_inputs[0].segments.map(segment => segment.raw_text))
      .toEqual(fixture.response.blocks.map(block => block.text));
    expect(unconfirmed.claims).toEqual([]);

    const confirmed = confirmFixture(unconfirmed);
    expect(confirmed.claims).toEqual([]); // 확인 자체가 주장 추출을 실행하지 않습니다.
    const review = prepareTwoManualClaims(confirmed);
    // 잘못된 호출자가 주장 레코드를 미리 붙여도 확인 전 문구를 보낼 수 없어야 합니다.
    const forged = structuredClone(unconfirmed);
    forged.claims = review.claims.map((claim, index) => ({
      ...claim, input_version: 1, text: unconfirmed.ad_inputs[0].segments[index].raw_text,
    }));
    await expect(runClaimReview(forged, claimIds[0], client, { accessToken }, now))
      .rejects.toThrow('사용자 확인 문구가 필요합니다');
    expect(fetcher).not.toHaveBeenCalled();

    const before = structuredClone(review);
    const views = await Promise.all(claimIds.map(id => runClaimReview(review, id, client, { accessToken }, now)));
    expectFourExistingRequests(calls, review);
    expect(review).toEqual(before);
    const [current] = getCurrentAnalysisInputs(review);
    expect(current).toMatchObject({ input_version: 2, status: 'confirmed', pending_segments: [] });
    expect(current.analysis_segments[0]).toMatchObject({
      raw_text: '12O시간 보습', confirmation: { text: '120시간 보습' },
    });
    const footnoteText = fixture.response.blocks[1].text;
    expect(current.analysis_segments[1]).toMatchObject({ raw_text: footnoteText, confirmation: { text: footnoteText } });
    expect(review.claims[1].text).toBe('  피부 수분량 12.5%*\n*1일 2회 사용 시, 개인차 있음.  ');
    expect(calls.filter(call => call.body.claim_id === claimIds[1]).map(call => call.body.claim_text))
      .toEqual(['피부 수분량 12.5%*\n*1일 2회 사용 시, 개인차 있음.', '피부 수분량 12.5%*\n*1일 2회 사용 시, 개인차 있음.']);
    for (const [index, view] of views.entries()) {
      expect(view).toMatchObject({
        request_id: review.application.request_id, claim_id: claimIds[index], input_version: 2,
        source: 'live', final_review: 'not_evaluated',
        regulations: { state: 'received', data: { claim_id: claimIds[index], status: 'ok' } },
        evidence: { state: 'received', data: { claim_id: claimIds[index], status: 'supported' } },
      });
      expect(getReviewFreshness(review, view)).toEqual({ status: 'current', current_input_version: 2 });
    }
  });

  it.each(['one_api', 'one_claim'] as const)('%s 실패 후에도 다른 주장·API의 응답과 인용을 보존한다', async failure => {
    const { unconfirmed } = await prepareOcrInput();
    const review = prepareTwoManualClaims(confirmFixture(unconfirmed));
    const { client, calls } = httpTestClient({
      fail: call => call.body.claim_id === claimIds[0] && (failure === 'one_claim' || call.url === evidenceUrl),
    });
    const [first, second] = await Promise.all(claimIds.map(id => runClaimReview(review, id, client, { accessToken }, now)));
    expectFourExistingRequests(calls, review);
    expect(first.evidence).toMatchObject({ state: 'failed', kind: 'http' });
    const firstExpected = createMockResponses(createClaimRequest(review, claimIds[0], now), 'supported');
    if (failure === 'one_claim') expect(first.regulations).toMatchObject({ state: 'failed', kind: 'http' });
    else expect(first.regulations).toMatchObject({ state: 'received', data: firstExpected.regulations });
    const secondExpected = createMockResponses(createClaimRequest(review, claimIds[1], now), 'supported');
    expect(second.regulations).toMatchObject({ state: 'received', data: secondExpected.regulations });
    expect(second.evidence).toMatchObject({ state: 'received', data: secondExpected.evidence });
    expect(secondExpected.evidence.comparisons[1].citations[0]).toMatchObject({
      document_id: review.claims[1].evidence_file_ids[0], page: 2,
      quote: '합성 결과: 피부 수분량 12.5%*\n*1일 2회 사용 시, 개인차 있음.',
    });
    expect(first.final_review).toBe('not_evaluated');
    expect(second.final_review).toBe('not_evaluated');
    expect(JSON.stringify([first, second])).not.toContain(accessToken);
  });

  it('HTTP 응답 대기 중 OCR 확인 문구를 수정하면 늦게 도착한 두 주장 결과를 재검사 대상으로 남긴다', async () => {
    const { unconfirmed } = await prepareOcrInput();
    const review = prepareTwoManualClaims(confirmFixture(unconfirmed));
    const before = structuredClone(review);
    let release!: () => void;
    const waitFor = new Promise<void>(resolve => { release = resolve; });
    const { client, calls } = httpTestClient({ waitFor });
    const running = Promise.all(claimIds.map(id => runClaimReview(review, id, client, { accessToken }, now)));
    expectFourExistingRequests(calls, review);
    const updated = confirmInputSegments(review, {
      input_id: review.ad_inputs[0].input_id, expected_version: 2, confirmed_at: changedAt,
      confirmations: [{ segment_id: 'ocr-1', text: '48시간 보습' }],
    });
    release();
    const completed = await running;
    for (const view of completed) {
      expect(view).toMatchObject({ input_version: 2, regulations: { state: 'received' }, evidence: { state: 'received' } });
      expect(getReviewFreshness(review, view)).toEqual({ status: 'current', current_input_version: 2 });
      expect(getReviewFreshness(updated, view)).toEqual({ status: 'needs_recheck', current_input_version: 3 });
    }
    await expect(runClaimReview(updated, claimIds[0], client, { accessToken }, now))
      .rejects.toThrow('광고 문구가 변경되어 재검토가 필요합니다');
    expect(calls).toHaveLength(4);
    expect(review).toEqual(before);
    expect(updated.claims).toEqual(before.claims);
    expect(updated.results).toEqual(before.results);
    expect(getCurrentAnalysisInputs(updated)[0].analysis_segments[0]).toMatchObject({
      raw_text: '12O시간 보습', confirmation: { text: '48시간 보습' },
    });
  });
});
