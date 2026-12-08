/** Agreed A -> B request fields. B owns the response contract, which is still pending. */
export const PRODUCT_TYPES = [
  'infant_care', 'bath', 'cleansing', 'eye_makeup', 'fragrance',
  'hair_coloring', 'color_makeup', 'hair_care', 'nail_care', 'shaving',
  'skin_care', 'deodorant', 'hair_removal', 'etc',
] as const;

export const FUNCTIONAL_TYPES = [
  'non_functional', 'whitening', 'wrinkle_improvement', 'uv_protection',
  'hair_coloring', 'hair_removal', 'hair_loss_relief', 'acne_prone_skin_relief',
  'skin_barrier_itch_relief', 'stretch_mark_redness_relief',
] as const;

export type ProductType = (typeof PRODUCT_TYPES)[number];
export type FunctionalType = (typeof FUNCTIONAL_TYPES)[number];

export interface ProductInfo {
  name: string;
  type: ProductType;
  functional_types: FunctionalType[];
}

export interface RegulationSearchRequest {
  request_id: string;
  claim_id: string;
  claim_text: string;
  product: ProductInfo;
}

export interface EvidenceVerificationRequest extends RegulationSearchRequest {
  evidence_file_ids: string[];
}

export class ContractValidationError extends Error {
  constructor(public readonly field: string, reason: string) {
    super(`${field}: ${reason}`);
    this.name = 'ContractValidationError';
  }
}

export function isUuidV4(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ContractValidationError(field, '객체가 필요합니다.');
  }
  return value as Record<string, unknown>;
}

function allowedFields(value: Record<string, unknown>, keys: string[], field: string): void {
  if (Object.keys(value).some(key => !keys.includes(key))) {
    throw new ContractValidationError(field, '지원하지 않는 필드가 있습니다.');
  }
}

function nonemptyText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ContractValidationError(field, '비어 있지 않은 문자열이 필요합니다.');
  }
  return value.trim();
}

function uuid(value: unknown, field: string): string {
  if (!isUuidV4(value)) {
    throw new ContractValidationError(field, 'UUID v4가 필요합니다.');
  }
  return value.toLowerCase();
}

function product(value: unknown): ProductInfo {
  const input = object(value, 'product');
  allowedFields(input, ['name', 'type', 'functional_types'], 'product');
  if (typeof input.type !== 'string' || !PRODUCT_TYPES.includes(input.type as ProductType)) {
    throw new ContractValidationError('product.type', '공통 제품 유형 코드가 필요합니다.');
  }
  if (!Array.isArray(input.functional_types) || input.functional_types.length === 0) {
    throw new ContractValidationError('product.functional_types', '하나 이상의 기능성 코드가 필요합니다.');
  }
  const functionalTypes = input.functional_types.map((value: unknown) => {
    if (typeof value !== 'string' || !FUNCTIONAL_TYPES.includes(value as FunctionalType)) {
      throw new ContractValidationError('product.functional_types', '지원하지 않는 기능성 코드입니다.');
    }
    return value as FunctionalType;
  });
  if (new Set(functionalTypes).size !== functionalTypes.length) {
    throw new ContractValidationError('product.functional_types', '코드를 중복 선택할 수 없습니다.');
  }
  if (functionalTypes.includes('non_functional') && functionalTypes.length !== 1) {
    throw new ContractValidationError('product.functional_types', 'non_functional은 단독으로 사용합니다.');
  }
  return {
    name: nonemptyText(input.name, 'product.name'),
    type: input.type as ProductType,
    functional_types: functionalTypes,
  };
}

function commonRequest(input: Record<string, unknown>): RegulationSearchRequest {
  return {
    request_id: uuid(input.request_id, 'request_id'),
    claim_id: uuid(input.claim_id, 'claim_id'),
    claim_text: nonemptyText(input.claim_text, 'claim_text'),
    product: product(input.product),
  };
}

/** Validate the wire request and return normalized values without mutating the input. */
export function validateRegulationSearchRequest(value: unknown): RegulationSearchRequest {
  const input = object(value, 'request');
  allowedFields(input, ['request_id', 'claim_id', 'claim_text', 'product'], 'request');
  return commonRequest(input);
}

/** File IDs are references, never credentials; actual file access checks belong to storage. */
export function validateEvidenceVerificationRequest(value: unknown): EvidenceVerificationRequest {
  const input = object(value, 'request');
  allowedFields(input, ['request_id', 'claim_id', 'claim_text', 'product', 'evidence_file_ids'], 'request');
  if (!Array.isArray(input.evidence_file_ids)
      || input.evidence_file_ids.length < 1 || input.evidence_file_ids.length > 4) {
    throw new ContractValidationError('evidence_file_ids', '파일 ID를 1~4개 전달해야 합니다.');
  }
  const fileIds = input.evidence_file_ids.map((value: unknown, index: number) =>
    uuid(value, `evidence_file_ids[${index}]`));
  if (new Set(fileIds).size !== fileIds.length) {
    throw new ContractValidationError('evidence_file_ids', '같은 파일 ID를 중복 전달할 수 없습니다.');
  }
  return { ...commonRequest(input), evidence_file_ids: fileIds };
}
