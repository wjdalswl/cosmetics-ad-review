import { describe, expect, it } from 'vitest';
import searchRequest from '../src/shared/contracts/regulation-search-request.example.json';
import evidenceRequest from '../src/shared/contracts/evidence-request.example.json';
import searchSuccess from '../src/shared/contracts/regulation-search-response.example.json';
import searchEmpty from '../src/shared/contracts/regulation-search-no-results-response.example.json';
import evidencePartial from '../src/shared/contracts/evidence-response.example.json';
import evidenceReadError from '../src/shared/contracts/evidence-read-error-response.example.json';
import {
  validateEvidenceVerificationRequest,
  validateRegulationSearchRequest,
} from '../src/shared/contracts/types';
import {
  parseEvidenceVerificationResponse,
  parseRegulationSearchResponse,
  ResponseContractError,
} from '../src/ad-review/b-responses';

const search = validateRegulationSearchRequest(searchRequest);
const evidence = validateEvidenceVerificationRequest(evidenceRequest);
const foreignUuid = 'aa2f1b50-6321-4d46-9e50-55c0f6b0e17b';

describe('A consumes existing B response examples', () => {
  it.each([searchSuccess, searchEmpty])('preserves the regulation $status response', (input) => {
    expect(parseRegulationSearchResponse(input, search)).toEqual(input);
  });

  it.each([evidencePartial, evidenceReadError])('preserves the evidence $status response', (input) => {
    expect(parseEvidenceVerificationResponse(input, evidence)).toEqual(input);
  });

  it('keeps partial findings when another file fails, without creating a new overall decision', () => {
    const result = parseEvidenceVerificationResponse(evidenceReadError, evidence);
    expect(result.status).toBe('error');
    expect(result.comparisons).toEqual(evidenceReadError.comparisons);
    expect(result.reviewed_document_ids).toEqual(evidenceReadError.reviewed_document_ids);
    expect(result.errors).toEqual(evidenceReadError.errors);
    expect(result.missing_information).toEqual([]);
  });

  it('accepts additional properties without making them required', () => {
    expect(parseRegulationSearchResponse({
      ...searchSuccess, future: true,
      results: searchSuccess.results.map(item => ({ ...item, future: true })),
    }, search)).toEqual(searchSuccess);
    expect(parseEvidenceVerificationResponse({
      ...evidencePartial, future: true,
      comparisons: evidencePartial.comparisons.map(item => ({ ...item, future: true })),
    }, evidence)).toEqual(evidencePartial);
  });

  it('keeps regulation error objects without inventing mandatory error fields', () => {
    const input = { ...searchEmpty, status: 'error', errors: [{ reason: '검색 실패' }] };
    expect(parseRegulationSearchResponse(input, search)).toEqual(input);
  });

  it('accepts section-only and page-only regulation citations and ordinary document IDs', () => {
    const input = structuredClone(searchSuccess);
    input.results[0].document_id = 'public-law-edition-2026';
    const passage = input.results[0];
    expect(parseRegulationSearchResponse({ ...input, results: [{ ...passage, page: null }] }, search)
      .results[0]).toMatchObject({ page: null, section: passage.section });
    expect(parseRegulationSearchResponse({ ...input, results: [{ ...passage, section: null }] }, search)
      .results[0]).toMatchObject({ page: passage.page, section: null });
  });

  it.each(['supported', 'partial', 'mismatch', 'insufficient', 'needs_review', 'error'])(
    'accepts the agreed %s status at both evidence levels without inferring a verdict', (status) => {
      const input = {
        ...evidencePartial, status,
        comparisons: [{ ...evidencePartial.comparisons[0], status, claim_value: null, evidence_value: null, citations: [] }],
      };
      expect(parseEvidenceVerificationResponse(input, evidence)).toEqual(input);
    },
  );
});

describe('response correlation and source locations', () => {
  it.each(['request_id', 'claim_id'] as const)('rejects another %s for both APIs', (field) => {
    expect(() => parseRegulationSearchResponse({ ...searchSuccess, [field]: foreignUuid }, search))
      .toThrow(ResponseContractError);
    expect(() => parseEvidenceVerificationResponse({ ...evidencePartial, [field]: foreignUuid }, evidence))
      .toThrow(ResponseContractError);
  });

  it('rejects invalid correlation UUIDs even if the supplied request repeats them', () => {
    const invalidRequest = { ...search, claim_id: 'claim-001' };
    expect(() => parseRegulationSearchResponse({ ...searchEmpty, claim_id: invalidRequest.claim_id }, invalidRequest))
      .toThrow('claim_id');
  });

  it('rejects another request’s reviewed file, citation, or file error', () => {
    expect(() => parseEvidenceVerificationResponse({ ...evidencePartial, reviewed_document_ids: [foreignUuid] }, evidence))
      .toThrow('reviewed_document_ids[0]');
    const citation = structuredClone(evidencePartial);
    citation.comparisons[0].citations[0].document_id = foreignUuid;
    expect(() => parseEvidenceVerificationResponse(citation, evidence)).toThrow('citations[0].document_id');
    const failure = structuredClone(evidenceReadError);
    failure.errors[0].document_id = foreignUuid;
    expect(() => parseEvidenceVerificationResponse(failure, evidence)).toThrow('errors[0].document_id');
  });

  it.each([0, -1, 1.5, NaN, Infinity, '1', null])('rejects invalid evidence page %j', (page) => {
    const original = evidencePartial.comparisons[0];
    const input = { ...evidencePartial, comparisons: [{
      ...original, citations: [{ ...original.citations[0], page }],
    }] };
    expect(() => parseEvidenceVerificationResponse(input, evidence)).toThrow('citations[0].page');
  });

  it('requires a regulation source location and rejects invalid physical pages', () => {
    const passage = searchSuccess.results[0];
    for (const location of [{ page: null, section: null }, { page: 0 }, { page: 1.5 }]) {
      expect(() => parseRegulationSearchResponse({
        ...searchSuccess, results: [{ ...passage, ...location }],
      }, search)).toThrow(ResponseContractError);
    }
  });

  it.each(['2026-02-30', '2026-13-01', '2026-1-01', undefined])('rejects invalid effective date %j', (effective_from) => {
    expect(() => parseRegulationSearchResponse({
      ...searchSuccess, results: [{ ...searchSuccess.results[0], effective_from }],
    }, search)).toThrow('effective_from');
  });
});

describe('required arrays and explicit null values', () => {
  it.each(['results', 'limitations', 'errors'])('requires the regulation %s array', (field) => {
    expect(() => parseRegulationSearchResponse({ ...searchEmpty, [field]: null }, search)).toThrow(field);
    const input: Record<string, unknown> = { ...searchEmpty };
    delete input[field];
    expect(() => parseRegulationSearchResponse(input, search)).toThrow(field);
  });

  it.each(['reviewed_document_ids', 'comparisons', 'missing_information', 'limitations', 'errors'])(
    'requires the evidence %s array', (field) => {
      expect(() => parseEvidenceVerificationResponse({ ...evidencePartial, [field]: null }, evidence)).toThrow(field);
      const input: Record<string, unknown> = { ...evidencePartial };
      delete input[field];
      expect(() => parseEvidenceVerificationResponse(input, evidence)).toThrow(field);
    },
  );

  it('requires per-comparison citations while not requiring top-level citations', () => {
    const comparison: Record<string, unknown> = { ...evidencePartial.comparisons[0] };
    delete comparison.citations;
    expect(() => parseEvidenceVerificationResponse({ ...evidencePartial, comparisons: [comparison] }, evidence))
      .toThrow('comparisons[0].citations');
    expect(parseEvidenceVerificationResponse(evidencePartial, evidence)).not.toHaveProperty('citations');
  });

  it('rejects omitted nullable values and malformed array items', () => {
    const comparison: Record<string, unknown> = { ...evidencePartial.comparisons[0] };
    delete comparison.claim_value;
    expect(() => parseEvidenceVerificationResponse({ ...evidencePartial, comparisons: [comparison] }, evidence))
      .toThrow('claim_value');
    expect(() => parseRegulationSearchResponse({ ...searchEmpty, errors: ['failed'] }, search)).toThrow('errors[0]');
    expect(() => parseEvidenceVerificationResponse({ ...evidencePartial, limitations: [null] }, evidence))
      .toThrow('limitations[0]');
  });
});
