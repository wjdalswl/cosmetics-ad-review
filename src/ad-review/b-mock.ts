import searchExample from '../shared/contracts/regulation-search-response.example.json';
import type { RegulationSearchRequest } from '../shared/contracts/types';
import type { EvidenceComparison, EvidenceStatus, EvidenceVerificationResponse, RegulationSearchResponse } from './b-responses';
import { BTransportError, type BCallContext, type BTransport } from './b-transport';

export const MOCK_SCENARIOS = [
  'supported', 'partial', 'mismatch', 'insufficient', 'needs_review',
  'no_results', 'search_error', 'file_read_error', 'extraction_failed', 'partial_extraction',
  'api_error', 'timeout',
] as const;
export type MockScenario = (typeof MOCK_SCENARIOS)[number];

/** 합성 예시입니다. 실제 PDF 내용이나 광고 적합성을 판정하는 함수가 아닙니다. */
export function createMockResponses(request: RegulationSearchRequest, scenario: MockScenario = 'partial') {
  const regulations: RegulationSearchResponse = {
    ...structuredClone(searchExample), request_id: request.request_id, claim_id: request.claim_id, status: 'ok',
    limitations: ['화면 개발용 합성 예시이며 실제 규정 검색 결과가 아닙니다.'],
  };
  if (scenario === 'no_results' || scenario === 'search_error') {
    regulations.status = scenario === 'no_results' ? 'no_results' : 'error';
    regulations.results = [];
    regulations.errors = scenario === 'search_error' ? [{ code: 'MOCK_SEARCH_FAILED', message: '합성 검색 실패 예시' }] : [];
  }

  const fileId = request.evidence_file_ids[0];
  if (!fileId) throw new Error('예시에도 계약에 맞는 증빙 파일 ID가 필요합니다.');
  const statuses: Partial<Record<MockScenario, EvidenceStatus>> = {
    supported: 'supported', partial: 'partial', mismatch: 'mismatch', insufficient: 'insufficient',
    needs_review: 'needs_review', file_read_error: 'error', extraction_failed: 'error', partial_extraction: 'needs_review',
  };
  const status = statuses[scenario] ?? 'partial';
  const comparison: EvidenceComparison = {
    field: 'product_identity', claim_value: request.product.name, evidence_value: request.product.name,
    status: 'supported', reason: '합성 예시에서 신청 제품명이 일치합니다.',
    citations: [{ document_id: fileId, page: 1, quote: `합성 자료: 시험 제품명 ${request.product.name}` }],
  };
  const evidence: EvidenceVerificationResponse = {
    request_id: request.request_id, claim_id: request.claim_id, status,
    reviewed_document_ids: [...request.evidence_file_ids], comparisons: [comparison],
    missing_information: [], limitations: ['화면 개발용 합성 예시이며 실제 PDF 검증 결과가 아닙니다.'], errors: [],
  };
  if (status === 'supported') {
    evidence.comparisons.push({
      field: 'endpoint', claim_value: request.claim_text, evidence_value: request.claim_text,
      status: 'supported', reason: '합성 예시에서 주장에 해당하는 결과를 확인했습니다.',
      citations: [{ document_id: fileId, page: 2, quote: `합성 결과: ${request.claim_text}` }],
    });
  } else if (status === 'mismatch') {
    comparison.evidence_value = '다른 합성 제품';
    comparison.status = 'mismatch';
    comparison.reason = '신청 제품과 합성 보고서의 제품명이 다릅니다.';
    comparison.citations[0].quote = '합성 자료: 시험 제품명 다른 합성 제품';
  } else if (status === 'insufficient') {
    evidence.comparisons = [{
      field: 'endpoint', claim_value: request.claim_text, evidence_value: null, status: 'insufficient',
      reason: '합성 자료에서 해당 주장을 판단할 결과를 찾지 못했습니다.', citations: [],
    }];
    evidence.missing_information = ['주장에 해당하는 시험 결과'];
  } else if (status === 'partial') {
    evidence.comparisons.push({
      field: 'endpoint', claim_value: request.claim_text, evidence_value: null, status: 'insufficient',
      reason: '제품은 확인했지만 주장 전체를 뒷받침할 근거는 부족한 합성 예시입니다.', citations: [],
    });
    evidence.missing_information = ['광고 주장의 나머지 조건을 확인할 근거'];
  } else if (status === 'needs_review') {
    evidence.limitations.push(scenario === 'partial_extraction'
      ? '1페이지는 추출했으나 2페이지는 이미지여서 원문 확인이 필요합니다.'
      : '모호한 표의 문맥을 사람이 확인해야 하는 합성 예시입니다.');
  }
  if (scenario === 'file_read_error' || scenario === 'extraction_failed') {
    const failedId = request.evidence_file_ids.at(-1)!;
    evidence.reviewed_document_ids = request.evidence_file_ids.filter(id => id !== failedId);
    evidence.comparisons = failedId === fileId ? [] : [comparison];
    evidence.errors = [{
      document_id: failedId,
      stage: scenario === 'file_read_error' ? 'file_read' : 'pdf_extract',
      code: scenario === 'file_read_error' ? 'STORAGE_READ_FAILED' : 'PDF_PARSE_FAILED',
      message: '합성 실패 예시입니다. 해당 파일의 내용은 확인하지 못했습니다.',
    }];
  }
  return { regulations, evidence };
}

async function delay(ms: number, context: BCallContext) {
  if (context.signal?.aborted) throw new BTransportError('aborted', '검토 요청이 취소되었습니다.');
  if (ms === 0) return;
  await new Promise<void>((resolve, reject) => {
    const finish = () => { context.signal?.removeEventListener('abort', cancel); resolve(); };
    const timer = setTimeout(finish, ms);
    const cancel = () => {
      clearTimeout(timer);
      context.signal?.removeEventListener('abort', cancel);
      reject(new BTransportError('aborted', '검토 요청이 취소되었습니다.'));
    };
    context.signal?.addEventListener('abort', cancel, { once: true });
  });
}

export function createMockBTransport(options: { scenario?: MockScenario; delayMs?: number } = {}): BTransport {
  const scenario = options.scenario ?? 'partial';
  const delayMs = options.delayMs ?? 0;
  if (!MOCK_SCENARIOS.includes(scenario) || !Number.isFinite(delayMs) || delayMs < 0) {
    throw new BTransportError('configuration', '예시 시나리오와 대기 시간을 확인해 주세요.');
  }
  async function respond(request: RegulationSearchRequest, context: BCallContext, evidence: boolean) {
    await delay(delayMs, context);
    if (scenario === 'api_error') throw new BTransportError('http', '합성 API 실패 예시입니다.', 503);
    if (scenario === 'timeout') throw new BTransportError('timeout', '합성 응답 시간 초과 예시입니다.');
    const responses = createMockResponses(request, scenario);
    return evidence ? responses.evidence : responses.regulations;
  }
  return {
    searchRegulations: (request, context) => respond(request, context, false),
    verifyEvidence: (request, context) => respond(request, context, true),
  };
}
