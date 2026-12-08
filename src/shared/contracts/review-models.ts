import { MAX_FILE_BYTES, type EvidenceUploadResult } from '../storage/evidence';
import { FUNCTIONAL_TYPES, PRODUCT_TYPES, isUuidV4, type ProductInfo } from './types';

/** A 내부 모델입니다. 이 필드들을 합의된 A → B 요청에 추가하지 않습니다. */
export interface Application {
  request_id: string;
  product: ProductInfo;
  ad_medium: 'online' | 'print' | 'broadcast' | 'packaging' | 'other';
  inquiry: string;
  functional_submission: {
    reporting: 'reported' | 'not_reported' | 'not_applicable' | 'unknown';
    review: 'reviewed' | 'not_reviewed' | 'not_applicable' | 'unknown';
  };
  infant_use: 'yes' | 'no' | 'unknown';
  /** 접근 주체의 불투명 식별자이며 파일 접근 토큰이나 개인정보가 아닙니다. */
  principal: { kind: 'session' | 'user'; id: string };
  created_at: string;
  status: 'draft' | 'awaiting_confirmation' | 'ready' | 'reviewing' | 'completed';
}

export type StorageReference = { kind: 'r2' | 'builder'; key: string };

/** 기존 업로드 응답의 파일 ID·이름·크기를 그대로 사용합니다. */
export type Attachment = EvidenceUploadResult['files'][number] & {
  request_id: string;
  purpose: 'advertisement' | 'evidence';
  mime_type: string;
} & (
  | { upload_status: 'pending' | 'uploading' | 'failed'; storage: null; expires_at: null; error: string | null }
  | { upload_status: 'uploaded' | 'expired'; storage: StorageReference; expires_at: string; error: null }
);

/** JS 문자열의 UTF-16 인덱스, 시작 포함·끝 제외. 원문을 trim하지 않습니다. */
export interface TextRange { start: number; end: number }

export interface AdSegment {
  segment_id: string;
  /** 파일의 물리 페이지(1부터). 직접 입력은 null입니다. */
  page: number | null;
  /** 페이지 좌상단 기준 0~1 정규화 좌표. 위치를 모르면 null입니다. */
  location: { x: number; y: number; width: number; height: number } | null;
  raw_text: string;
  text_status: 'available' | 'needs_ocr' | 'error';
  confirmation:
    | { status: 'unconfirmed' }
    | { status: 'confirmed'; text: string; confirmed_at: string };
}

export interface AdInput {
  input_id: string;
  request_id: string;
  /** 같은 광고 입력의 수정본은 같은 input_id와 증가한 version을 사용합니다. */
  version: number;
  source: { kind: 'direct' } | { kind: 'file'; file_id: string };
  segments: AdSegment[];
}

export interface Claim {
  /** 확인 문구/입력 버전이 달라지면 새 UUID를 발급합니다. */
  claim_id: string;
  request_id: string;
  input_id: string;
  input_version: number;
  segment_id: string;
  text: string;
  /** 사용자가 새로 입력해 원문 대응 위치가 없으면 null입니다. */
  original_range: TextRange | null;
  confirmed_range: TextRange;
  rule_ids: string[];
  check_items: { check_id: string; description: string }[];
  required_evidence_types: string[];
  evidence_file_ids: string[];
}

/** B 응답의 기존 ID와 A 호출 문맥을 묶습니다. B 응답 본문에 버전을 요구하지 않습니다. */
export interface ResponseReference {
  kind: 'regulation_search' | 'evidence_verification';
  request_id: string;
  claim_id: string;
  input_version: number;
  source: 'mock' | 'live';
}

export type ReviewCitation =
  | { kind: 'evidence'; file_id: string; page: number; quote: string }
  | { kind: 'regulation'; document_id: string; chunk_id: string; page: number | null;
      section: string | null; quote: string; source_url: string };

export interface Revision {
  text: string;
  reason: string;
  /** 제안만 있을 때는 null. 적용했다면 실제 확인 문구의 위치를 가리킵니다. */
  applied_to: { input_id: string; input_version: number; segment_id: string; range: TextRange } | null;
}

export type ReviewResult = {
  result_id: string;
  request_id: string;
  claim_id: string;
  input_version: number;
  reasons: string[];
  response_refs: ResponseReference[];
  citations: ReviewCitation[];
  revisions: Revision[];
  recheck_of_result_id: string | null;
  unknown_items: string[];
  /** 검토 기준일 YYYY-MM-DD. 아직 기준일을 확인하지 않았다면 null입니다. */
  rules_as_of: string | null;
} & (
  | { state: 'not_checked' | 'checking'; severity: null }
  | { state: 'reviewed' | 'needs_review' | 'error'; severity: 'info' | 'warning' | 'high' | null }
);

export interface ReviewCase {
  application: Application;
  attachments: Attachment[];
  ad_inputs: AdInput[];
  claims: Claim[];
  results: ReviewResult[];
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ReviewCase: ${message}`);
}

function id(value: string, field: string): void {
  ensure(isUuidV4(value) && value === value.toLowerCase(), `${field}: 소문자 UUID v4가 필요합니다.`);
}

function text(value: string, field: string): void {
  ensure(typeof value === 'string' && value.trim().length > 0, `${field}: 빈 문자열은 사용할 수 없습니다.`);
}

function timestamp(value: string, field: string): number {
  const time = Date.parse(value);
  ensure(Number.isFinite(time) && new Date(time).toISOString() === value, `${field}: UTC ISO 시각이 필요합니다.`);
  return time;
}

function positiveInteger(value: number, field: string): void {
  ensure(Number.isSafeInteger(value) && value > 0, `${field}: 1 이상의 정수가 필요합니다.`);
}

function range(value: TextRange, source: string, field: string): void {
  ensure(Number.isSafeInteger(value.start) && Number.isSafeInteger(value.end)
    && value.start >= 0 && value.start < value.end && value.end <= source.length,
  `${field}: 원문 범위를 벗어났습니다.`);
}

function uniqueText(values: string[], field: string): void {
  values.forEach(value => text(value, field));
  ensure(new Set(values).size === values.length, `${field}: 중복 값이 있습니다.`);
}

function indexById<T>(items: T[], getId: (item: T) => string, field: string): Map<string, T> {
  const index = new Map<string, T>();
  for (const item of items) {
    const key = getId(item);
    id(key, field);
    ensure(!index.has(key), `${field}: 중복 ID입니다.`);
    index.set(key, item);
  }
  return index;
}

/**
 * 타입이 있는 A 내부 데이터의 참조·위치·버전 일관성 검사입니다. 입력을 변경하거나
 * 파일/네트워크를 읽지 않으며, B JSON 파서·파일 접근 권한 검사·광고 판정을 대신하지 않습니다.
 * 만료 시각과 현재 시각의 비교는 실제 전송 직전에 수행합니다(이력 조회는 허용).
 */
export function validateReviewCase(input: ReviewCase): void {
  const { application, attachments, ad_inputs: adInputs, claims, results } = input;
  id(application.request_id, 'application.request_id');
  text(application.product.name, 'application.product.name');
  ensure(PRODUCT_TYPES.includes(application.product.type), 'application.product.type: 알 수 없는 제품 유형입니다.');
  const functional = application.product.functional_types;
  uniqueText(functional, 'application.product.functional_types');
  ensure(functional.length > 0 && functional.every(value => FUNCTIONAL_TYPES.includes(value))
    && (!functional.includes('non_functional') || functional.length === 1),
  'application.product.functional_types: 기능성 코드 조합이 잘못되었습니다.');
  text(application.principal.id, 'application.principal.id');
  const createdAt = timestamp(application.created_at, 'application.created_at');
  const ownRequest = (requestId: string, field: string) => {
    ensure(requestId === application.request_id, `${field}: 다른 신청의 데이터입니다.`);
  };

  const files = indexById(attachments, file => file.file_id, 'attachment.file_id');
  for (const file of attachments) {
    ownRequest(file.request_id, 'attachment.request_id');
    text(file.name, 'attachment.name');
    text(file.mime_type, 'attachment.mime_type');
    positiveInteger(file.size_bytes, 'attachment.size_bytes');
    if (file.purpose === 'evidence') {
      ensure(file.mime_type === 'application/pdf' && file.size_bytes <= MAX_FILE_BYTES,
        'attachment: 증빙은 10 MiB 이하 PDF입니다.');
    }
    if (file.upload_status === 'uploaded' || file.upload_status === 'expired') {
      ensure(file.storage !== null && file.error === null, 'attachment.storage: 저장 상태와 맞지 않습니다.');
      text(file.storage.key, 'attachment.storage.key');
      ensure(timestamp(file.expires_at, 'attachment.expires_at') > createdAt,
        'attachment.expires_at: 신청 생성 이후여야 합니다.');
      if (file.purpose === 'evidence') {
        ensure(file.storage.kind === 'r2'
          && file.storage.key === `evidence/${application.request_id}/${file.file_id}.pdf`,
        'attachment.storage: 기존 증빙 R2 경로와 일치해야 합니다.');
      }
    } else {
      ensure(file.storage === null && file.expires_at === null, 'attachment.storage: 업로드 전에는 저장 참조가 없습니다.');
      if (file.upload_status === 'failed') text(file.error ?? '', 'attachment.error');
      else ensure(file.error === null, 'attachment.error: 실패 상태에서만 오류를 기록합니다.');
    }
  }

  const inputs = new Map<string, AdInput>();
  for (const ad of adInputs) {
    id(ad.input_id, 'ad_input.input_id');
    ownRequest(ad.request_id, 'ad_input.request_id');
    positiveInteger(ad.version, 'ad_input.version');
    const key = `${ad.input_id}/${ad.version}`;
    ensure(!inputs.has(key), 'ad_input: 중복 입력 버전입니다.');
    inputs.set(key, ad);
    if (ad.source.kind === 'file') {
      const file = files.get(ad.source.file_id);
      ensure(file?.purpose === 'advertisement', 'ad_input.source: 현재 신청의 광고 파일이 필요합니다.');
      ensure(ad.segments.length === 0 || file.upload_status === 'uploaded' || file.upload_status === 'expired',
        'ad_input.source: 저장하지 않은 파일의 추출 문구를 사용할 수 없습니다.');
    }
    uniqueText(ad.segments.map(segment => segment.segment_id), 'ad_input.segment_id');
    for (const segment of ad.segments) {
      if (ad.source.kind === 'direct') {
        ensure(segment.page === null && segment.location === null, 'ad_input.segment: 직접 입력에는 파일 위치가 없습니다.');
      } else {
        positiveInteger(segment.page ?? 0, 'ad_input.segment.page');
      }
      if (segment.location !== null) {
        const { x, y, width, height } = segment.location;
        ensure([x, y, width, height].every(Number.isFinite)
          && x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1,
        'ad_input.segment.location: 페이지 안의 정규화 좌표가 필요합니다.');
      }
      if (segment.confirmation.status === 'confirmed') {
        text(segment.confirmation.text, 'ad_input.confirmation.text');
        ensure(timestamp(segment.confirmation.confirmed_at, 'ad_input.confirmed_at') >= createdAt,
          'ad_input.confirmed_at: 신청 생성 이전일 수 없습니다.');
      }
    }
  }

  const findSegment = (inputId: string, version: number, segmentId: string, field: string) => {
    const ad = inputs.get(`${inputId}/${version}`);
    ensure(ad, `${field}: 광고 입력/버전을 찾을 수 없습니다.`);
    const segment = ad.segments.find(item => item.segment_id === segmentId);
    ensure(segment, `${field}: 입력 구간을 찾을 수 없습니다.`);
    ensure(segment.confirmation.status === 'confirmed', `${field}: 사용자 확인 문구가 필요합니다.`);
    return { segment, confirmedText: segment.confirmation.text };
  };

  const claimIndex = indexById(claims, claim => claim.claim_id, 'claim.claim_id');
  for (const claim of claims) {
    ownRequest(claim.request_id, 'claim.request_id');
    const { segment, confirmedText } = findSegment(claim.input_id, claim.input_version, claim.segment_id, 'claim');
    text(claim.text, 'claim.text');
    if (claim.original_range !== null) range(claim.original_range, segment.raw_text, 'claim.original_range');
    range(claim.confirmed_range, confirmedText, 'claim.confirmed_range');
    ensure(confirmedText.slice(claim.confirmed_range.start, claim.confirmed_range.end) === claim.text,
      'claim.text: 확인 문구의 지정된 범위와 일치하지 않습니다.');
    uniqueText(claim.rule_ids, 'claim.rule_ids');
    uniqueText(claim.check_items.map(item => item.check_id), 'claim.check_items');
    claim.check_items.forEach(item => text(item.description, 'claim.check_items.description'));
    uniqueText(claim.required_evidence_types, 'claim.required_evidence_types');
    uniqueText(claim.evidence_file_ids, 'claim.evidence_file_ids');
    ensure(claim.evidence_file_ids.length <= 4, 'claim.evidence_file_ids: 증빙은 최대 4개입니다.');
    for (const fileId of claim.evidence_file_ids) {
      ensure(files.get(fileId)?.purpose === 'evidence', 'claim.evidence_file_ids: 현재 신청의 증빙 파일이 필요합니다.');
    }
  }

  const resultIndex = indexById(results, result => result.result_id, 'result.result_id');
  for (const result of results) {
    ownRequest(result.request_id, 'result.request_id');
    const claim = claimIndex.get(result.claim_id);
    ensure(claim, 'result.claim_id: 주장을 찾을 수 없습니다.');
    ensure(result.input_version === claim.input_version, 'result.input_version: 주장의 입력 버전과 다릅니다.');
    if (result.state === 'not_checked' || result.state === 'checking') {
      ensure(result.severity === null, 'result.severity: 검토 전에는 심각도를 확정하지 않습니다.');
    }
    result.reasons.forEach(reason => text(reason, 'result.reasons'));
    result.unknown_items.forEach(item => text(item, 'result.unknown_items'));
    if (result.rules_as_of !== null) {
      const date = Date.parse(`${result.rules_as_of}T00:00:00.000Z`);
      ensure(/^\d{4}-\d{2}-\d{2}$/.test(result.rules_as_of) && Number.isFinite(date)
        && new Date(date).toISOString().slice(0, 10) === result.rules_as_of,
      'result.rules_as_of: 유효한 YYYY-MM-DD가 필요합니다.');
    }
    uniqueText(result.response_refs.map(ref => ref.kind), 'result.response_refs');
    for (const ref of result.response_refs) {
      ensure(ref.request_id === result.request_id && ref.claim_id === result.claim_id
        && ref.input_version === result.input_version, 'result.response_refs: 다른 신청·주장·입력 버전의 응답입니다.');
    }
    for (const citation of result.citations) {
      text(citation.quote, 'result.citation.quote');
      if (citation.kind === 'evidence') {
        ensure(claim.evidence_file_ids.includes(citation.file_id), 'result.citation.file_id: 주장에 연결하지 않은 증빙입니다.');
        positiveInteger(citation.page, 'result.citation.page');
      } else {
        text(citation.document_id, 'result.citation.document_id');
        text(citation.chunk_id, 'result.citation.chunk_id');
        ensure(citation.page !== null || citation.section !== null, 'result.citation: 규정 페이지 또는 조항이 필요합니다.');
        if (citation.page !== null) positiveInteger(citation.page, 'result.citation.page');
        if (citation.section !== null) text(citation.section, 'result.citation.section');
        ensure(/^https?:\/\//.test(citation.source_url), 'result.citation.source_url: 원문 URL이 필요합니다.');
      }
    }
    for (const revision of result.revisions) {
      text(revision.text, 'result.revision.text');
      text(revision.reason, 'result.revision.reason');
      const target = revision.applied_to;
      if (target !== null) {
        ensure(target.input_id === claim.input_id && target.input_version > result.input_version,
          'result.revision: 같은 광고 입력의 이후 버전이어야 합니다.');
        const { confirmedText } = findSegment(target.input_id, target.input_version, target.segment_id, 'result.revision');
        range(target.range, confirmedText, 'result.revision.range');
        ensure(confirmedText.slice(target.range.start, target.range.end) === revision.text,
          'result.revision.text: 적용한 확인 문구와 일치하지 않습니다.');
      }
    }
    if (result.recheck_of_result_id !== null) {
      const previous = resultIndex.get(result.recheck_of_result_id);
      ensure(previous, 'result.recheck_of_result_id: 이전 검토 결과를 찾을 수 없습니다.');
      const previousClaim = claimIndex.get(previous.claim_id);
      ensure(previousClaim?.input_id === claim.input_id && previous.input_version < result.input_version,
        'result.recheck_of_result_id: 같은 광고 입력의 이전 버전 결과여야 합니다.');
    }
  }
}
