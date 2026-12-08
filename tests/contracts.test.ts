import { describe, expect, it } from 'vitest';
import {
  ContractValidationError,
  validateEvidenceVerificationRequest,
  validateRegulationSearchRequest,
} from '../src/shared/contracts/types';

const requestId = '550e8400-e29b-41d4-a716-446655440000';
const fileId = 'f73e832d-6e71-4a92-8c9e-1f97d59b83a0';

function searchRequest() {
  return {
    request_id: requestId,
    claim_text: '120시간 보습',
    product: { name: '합성 예시 크림', type: 'skin_care', functional_types: ['non_functional'] },
  };
}

describe('A → B 공통 요청 계약', () => {
  it('일반 화장품 요청을 검증하고 입력을 변경하지 않고 정규화한다', () => {
    const input = searchRequest();
    input.request_id = requestId.toUpperCase();
    input.claim_text = '  120시간 보습\n';
    input.product.name = ' 합성 예시 크림 ';
    const result = validateRegulationSearchRequest(input);
    expect(result).toEqual(searchRequest());
    expect(result.product).not.toBe(input.product);
    expect(result.product.functional_types).not.toBe(input.product.functional_types);
    expect(input.claim_text).toBe('  120시간 보습\n');
    expect(input.request_id).toBe(requestId.toUpperCase());
  });

  it('복수 기능성 선택을 두 API에서 동일하게 허용한다', () => {
    const input = searchRequest();
    input.product.functional_types = ['whitening', 'wrinkle_improvement'];
    const search = validateRegulationSearchRequest(input);
    const verification = validateEvidenceVerificationRequest({ ...input, evidence_file_ids: [fileId] });
    expect(verification.product).toEqual(search.product);
    expect(search.product.functional_types).toEqual(['whitening', 'wrinkle_improvement']);
  });

  it.each([
    [],
    ['non_functional', 'whitening'],
    ['whitening', 'whitening'],
    ['unknown'],
  ].map(functionalTypes => ({ functionalTypes })))('잘못된 기능성 선택 $functionalTypes를 두 API에서 모두 거부한다', ({ functionalTypes }) => {
    const input = searchRequest();
    input.product.functional_types = functionalTypes;
    expect(() => validateRegulationSearchRequest(input)).toThrow(ContractValidationError);
    expect(() => validateEvidenceVerificationRequest({ ...input, evidence_file_ids: [fileId] }))
      .toThrow(ContractValidationError);
  });

  it('크림의 과거 코드 cream은 거부하고 skin_care와 서비스 보조값 etc는 허용한다', () => {
    const input = searchRequest();
    input.product.type = 'cream';
    expect(() => validateRegulationSearchRequest(input)).toThrow('product.type');
    input.product.type = 'etc';
    expect(validateRegulationSearchRequest(input).product.type).toBe('etc');
  });

  it.each(['claim_text', 'request_id', 'product'])('필수 필드 %s가 빠진 요청을 거부한다', (field) => {
    const input: Record<string, unknown> = searchRequest();
    delete input[field];
    expect(() => validateRegulationSearchRequest(input)).toThrow(ContractValidationError);
  });

  it('빈 문구·제품명과 UUID v4가 아닌 신청 ID를 거부한다', () => {
    expect(() => validateRegulationSearchRequest({ ...searchRequest(), claim_text: ' \n ' }))
      .toThrow('claim_text');
    const input = searchRequest();
    input.product.name = '\t';
    expect(() => validateRegulationSearchRequest(input)).toThrow('product.name');
    expect(() => validateRegulationSearchRequest({ ...searchRequest(), request_id: 'request-001' }))
      .toThrow('request_id');
    expect(() => validateRegulationSearchRequest({
      ...searchRequest(), request_id: '550e8400-e29b-11d4-a716-446655440000',
    })).toThrow('request_id');
  });

  it('이전 계약 필드와 검색 요청에 잘못 추가한 증빙 필드를 조용히 무시하지 않는다', () => {
    expect(() => validateRegulationSearchRequest({ ...searchRequest(), document_ids: [] }))
      .toThrow(ContractValidationError);
    expect(() => validateRegulationSearchRequest({ ...searchRequest(), evidence_file_ids: [fileId] }))
      .toThrow(ContractValidationError);
    const input = searchRequest();
    expect(() => validateRegulationSearchRequest({
      ...input, product: { ...input.product, functional_status: 'general' },
    })).toThrow(ContractValidationError);
  });
});

describe('증빙 검증 파일 ID 계약', () => {
  it('증빙 UUID를 소문자로 정규화하고 1개와 4개 경계를 허용한다', () => {
    const one = validateEvidenceVerificationRequest({
      ...searchRequest(), evidence_file_ids: [fileId.toUpperCase()],
    });
    expect(one.evidence_file_ids).toEqual([fileId]);
    const four = Array.from({ length: 4 }, (_, i) => `f73e832d-6e71-4a92-8c9e-1f97d59b83a${i}`);
    expect(validateEvidenceVerificationRequest({ ...searchRequest(), evidence_file_ids: four })
      .evidence_file_ids).toEqual(four);
  });

  it.each([
    undefined,
    [],
    [fileId, fileId.toUpperCase()],
    ['file-001'],
    ['f73e832d-6e71-4a92-7c9e-1f97d59b83a0'],
    Array.from({ length: 5 }, (_, i) => `f73e832d-6e71-4a92-8c9e-1f97d59b83a${i}`),
  ].map(fileIds => ({ fileIds })))('누락·중복·잘못된 UUID·5개 초과 파일을 거부한다 ($fileIds)', ({ fileIds }) => {
    expect(() => validateEvidenceVerificationRequest({ ...searchRequest(), evidence_file_ids: fileIds }))
      .toThrow(ContractValidationError);
  });
});
