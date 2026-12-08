import { validateReviewCase, type ReviewCase } from '../shared/contracts/review-models';
import { validateRegulationSearchRequest, type RegulationSearchRequest } from '../shared/contracts/types';
import type { BClient } from './b-client';
import { ResponseContractError, type EvidenceVerificationResponse, type RegulationSearchResponse } from './b-responses';
import { BTransportError, type BCallContext, type BFailureKind } from './b-transport';

/** 내부 필드·저장 경로·입력 버전을 B 요청 JSON으로 복사하지 않습니다. */
export function createClaimRequest(review: ReviewCase, claimId: string, now: Date = new Date()): RegulationSearchRequest {
  validateReviewCase(review);
  const claim = review.claims.find(item => item.claim_id === claimId);
  if (!claim) throw new Error('현재 신청에서 광고 주장을 찾지 못했습니다.');
  if (!Number.isFinite(now.getTime())) throw new Error('현재 시각이 유효하지 않습니다.');
  for (const id of claim.evidence_file_ids) {
    const file = review.attachments.find(item => item.file_id === id);
    if (!file || file.purpose !== 'evidence' || file.mime_type !== 'application/pdf'
      || file.upload_status !== 'uploaded' || Date.parse(file.expires_at) <= now.getTime()) {
      throw new Error('현재 신청의 업로드 완료·보관 기간 내 증빙 PDF가 필요합니다.');
    }
  }
  return validateRegulationSearchRequest({
    request_id: claim.request_id, claim_id: claim.claim_id, claim_text: claim.text,
    product: review.application.product, evidence_file_ids: [...claim.evidence_file_ids],
  });
}

export type BCallState<T> =
  | { state: 'processing' }
  | { state: 'received'; data: T; label: string }
  | { state: 'failed'; kind: BFailureKind; message: string };

/** 화면용 A 문맥이며 B의 응답 status와 별개입니다. */
export interface ClaimReviewView {
  request_id: string;
  claim_id: string;
  input_version: number;
  source: 'mock' | 'live';
  regulations: BCallState<RegulationSearchResponse>;
  evidence: BCallState<EvidenceVerificationResponse>;
  /** 자료 수집만 수행하므로 최종 광고 판정을 완료했다고 표시하지 않습니다. */
  final_review: 'not_evaluated';
}

const regulationLabels = {
  ok: '관련 규정 원문을 찾았습니다',
  no_results: '관련 규정을 찾지 못했습니다',
  error: '규정 검색을 완료하지 못했습니다',
};
const evidenceLabels = {
  supported: '제출 자료에서 주장 근거를 확인했습니다',
  partial: '일부 조건의 근거만 확인했습니다',
  mismatch: '광고와 제출 자료의 내용이 다릅니다',
  insufficient: '판단에 필요한 자료가 부족합니다',
  needs_review: '원문을 사람이 확인해야 합니다',
  error: '증빙 검증을 완료하지 못했습니다',
};

export function createPendingClaimReview(
  review: ReviewCase, claimId: string, source: BClient['mode'], now: Date = new Date(),
): ClaimReviewView {
  const request = createClaimRequest(review, claimId, now);
  return {
    request_id: request.request_id, claim_id: request.claim_id,
    input_version: review.claims.find(claim => claim.claim_id === claimId)!.input_version,
    source, regulations: { state: 'processing' }, evidence: { state: 'processing' }, final_review: 'not_evaluated',
  };
}

function failed(error: unknown): { state: 'failed'; kind: BFailureKind; message: string } {
  if (error instanceof ResponseContractError) {
    return { state: 'failed', kind: 'invalid_response', message: 'B 응답의 형식 또는 요청 연결을 확인할 수 없습니다.' };
  }
  if (error instanceof BTransportError) return { state: 'failed', kind: error.kind, message: error.message };
  return { state: 'failed', kind: 'network', message: 'B API 호출을 완료하지 못했습니다.' };
}

/** 한 API가 실패해도 다른 API에서 받은 출처·부분 결과를 보존합니다. */
export async function runClaimReview(
  review: ReviewCase, claimId: string, client: BClient, context: BCallContext = {}, now: Date = new Date(),
): Promise<ClaimReviewView> {
  const view = createPendingClaimReview(review, claimId, client.mode, now);
  const request = createClaimRequest(review, claimId, now);
  const [regulations, evidence] = await Promise.allSettled([
    client.searchRegulations(request, context), client.verifyEvidence(request, context),
  ]);
  view.regulations = regulations.status === 'fulfilled'
    ? { state: 'received', data: regulations.value, label: regulationLabels[regulations.value.status] }
    : failed(regulations.reason);
  view.evidence = evidence.status === 'fulfilled'
    ? { state: 'received', data: evidence.value, label: evidenceLabels[evidence.value.status] }
    : failed(evidence.reason);
  return view;
}
