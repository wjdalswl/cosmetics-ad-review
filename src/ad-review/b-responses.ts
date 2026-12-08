import {
  isUuidV4,
  type EvidenceVerificationRequest,
  type RegulationSearchRequest,
} from '../shared/contracts/types';

// A's consumer of the existing docs/api-contract.md response shapes.
// These types neither change B's API nor decide whether an advertisement is lawful.
export interface RegulationPassage {
  chunk_id: string;
  document_id: string;
  text: string;
  source_title: string;
  source_url: string;
  page: number | null;
  section: string | null;
  effective_from: string | null;
  effective_to: string | null;
}

export interface RegulationSearchResponse {
  request_id: string;
  claim_id: string;
  status: 'ok' | 'no_results' | 'error';
  results: RegulationPassage[];
  limitations: string[];
  // The contract specifies objects but does not require code/message fields here.
  errors: Record<string, unknown>[];
}

const EVIDENCE_STATUSES = ['supported', 'partial', 'mismatch', 'insufficient', 'needs_review', 'error'] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];
const COMPARISON_FIELDS = ['product_identity', 'usage_conditions', 'measurement_time', 'endpoint'] as const;

export interface EvidenceCitation {
  document_id: string;
  page: number;
  quote: string;
}

export interface EvidenceComparison {
  field: (typeof COMPARISON_FIELDS)[number];
  claim_value: string | null;
  evidence_value: string | null;
  status: EvidenceStatus;
  reason: string;
  citations: EvidenceCitation[];
}

export interface EvidenceVerificationResponse {
  request_id: string;
  claim_id: string;
  status: EvidenceStatus;
  reviewed_document_ids: string[];
  comparisons: EvidenceComparison[];
  missing_information: string[];
  limitations: string[];
  errors: {
    stage: string;
    document_id: string;
    code: string;
    message: string;
  }[];
}

export class ResponseContractError extends Error {
  constructor(public readonly field: string, reason: string) {
    super(`${field}: ${reason}`);
    this.name = 'ResponseContractError';
  }
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ResponseContractError(field, '객체가 필요합니다.');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new ResponseContractError(field, '문자열이 필요합니다.');
  // Preserve source quotations and B's wording, including whitespace.
  return value;
}

function nullableText(value: unknown, field: string): string | null {
  return value === null ? null : text(value, field);
}

function array<T>(value: unknown, field: string, parse: (item: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) throw new ResponseContractError(field, '빈 값도 배열로 전달해야 합니다.');
  return value.map((item, index) => parse(item, `${field}[${index}]`));
}

function choice<T extends string>(value: unknown, field: string, choices: readonly T[]): T {
  if (typeof value !== 'string' || !choices.includes(value as T)) {
    throw new ResponseContractError(field, '계약에 정의된 값이 필요합니다.');
  }
  return value as T;
}

function page(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ResponseContractError(field, '1부터 시작하는 정수 물리 페이지가 필요합니다.');
  }
  return value;
}

function date(value: unknown, field: string): string | null {
  if (value === null) return null;
  const result = text(value, field);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) {
    throw new ResponseContractError(field, 'YYYY-MM-DD 또는 null이 필요합니다.');
  }
  const parsed = new Date(`${result}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== result) {
    throw new ResponseContractError(field, '존재하는 날짜가 필요합니다.');
  }
  return result;
}

function correlation(input: Record<string, unknown>, request: RegulationSearchRequest) {
  const result = { request_id: '', claim_id: '' };
  for (const field of ['request_id', 'claim_id'] as const) {
    const value = input[field];
    if (!isUuidV4(value) || value.toLowerCase() !== request[field].toLowerCase()) {
      throw new ResponseContractError(field, '현재 요청의 UUID와 일치해야 합니다.');
    }
    result[field] = value;
  }
  return result;
}

function passage(value: unknown, path: string): RegulationPassage {
  const input = object(value, path);
  const physicalPage = input.page === null ? null : page(input.page, `${path}.page`);
  const section = nullableText(input.section, `${path}.section`);
  if (physicalPage === null && (section === null || section.trim().length === 0)) {
    throw new ResponseContractError(path, '물리 페이지 또는 조항 위치가 필요합니다.');
  }
  return {
    chunk_id: text(input.chunk_id, `${path}.chunk_id`),
    document_id: text(input.document_id, `${path}.document_id`),
    text: text(input.text, `${path}.text`),
    source_title: text(input.source_title, `${path}.source_title`),
    source_url: text(input.source_url, `${path}.source_url`),
    page: physicalPage,
    section,
    effective_from: date(input.effective_from, `${path}.effective_from`),
    effective_to: date(input.effective_to, `${path}.effective_to`),
  };
}

export function parseRegulationSearchResponse(
  value: unknown, request: RegulationSearchRequest,
): RegulationSearchResponse {
  const input = object(value, 'response');
  return {
    ...correlation(input, request),
    status: choice(input.status, 'status', ['ok', 'no_results', 'error']),
    results: array(input.results, 'results', passage),
    limitations: array(input.limitations, 'limitations', text),
    errors: array(input.errors, 'errors', (item, path) => ({ ...object(item, path) })),
  };
}

export function parseEvidenceVerificationResponse(
  value: unknown, request: EvidenceVerificationRequest,
): EvidenceVerificationResponse {
  const input = object(value, 'response');
  const fileIds = new Set(request.evidence_file_ids.map(id => id.toLowerCase()));
  function fileId(value: unknown, field: string): string {
    if (!isUuidV4(value) || !fileIds.has(value.toLowerCase())) {
      throw new ResponseContractError(field, '현재 요청에 포함된 파일 UUID가 필요합니다.');
    }
    return value;
  }
  function citation(value: unknown, path: string): EvidenceCitation {
    const input = object(value, path);
    return {
      document_id: fileId(input.document_id, `${path}.document_id`),
      page: page(input.page, `${path}.page`),
      quote: text(input.quote, `${path}.quote`),
    };
  }
  function comparison(value: unknown, path: string): EvidenceComparison {
    const input = object(value, path);
    return {
      field: choice(input.field, `${path}.field`, COMPARISON_FIELDS),
      claim_value: nullableText(input.claim_value, `${path}.claim_value`),
      evidence_value: nullableText(input.evidence_value, `${path}.evidence_value`),
      status: choice(input.status, `${path}.status`, EVIDENCE_STATUSES),
      reason: text(input.reason, `${path}.reason`),
      citations: array(input.citations, `${path}.citations`, citation),
    };
  }
  return {
    ...correlation(input, request),
    status: choice(input.status, 'status', EVIDENCE_STATUSES),
    reviewed_document_ids: array(input.reviewed_document_ids, 'reviewed_document_ids', fileId),
    comparisons: array(input.comparisons, 'comparisons', comparison),
    missing_information: array(input.missing_information, 'missing_information', text),
    limitations: array(input.limitations, 'limitations', text),
    errors: array(input.errors, 'errors', (item, path) => {
      const error = object(item, path);
      return {
        stage: text(error.stage, `${path}.stage`),
        document_id: fileId(error.document_id, `${path}.document_id`),
        code: text(error.code, `${path}.code`),
        message: text(error.message, `${path}.message`),
      };
    }),
  };
}
