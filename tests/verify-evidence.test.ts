/// <reference types="vite/client" />
import { expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { compareEvidence, verifyEvidence } from '../src/evidence/verify';
import { uploadEvidenceFiles } from '../src/shared/storage/evidence';
import { validateEvidenceVerificationRequest } from '../src/shared/contracts/types';
import request from '../src/shared/contracts/evidence-request.example.json';
import normal from '../evals/dev/evidence/cases/case-01-normal/report.pdf?inline';
import narrative from '../evals/dev/evidence/cases/case-13-narrative-report/report.pdf?inline';
import short from '../evals/dev/evidence/cases/case-04-time-insufficient/report.pdf?inline';

it.each([[normal, 'supported', 4], [narrative, 'supported', 2], [short, 'partial', 4]] as const)(
  'reads a submitted PDF and returns a cited claim result', async (url, status, page) => {
    const bucket = (env as unknown as { EVIDENCE_BUCKET: R2Bucket }).EVIDENCE_BUCKET;
    const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
    const saved = await uploadEvidenceFiles(bucket, [new File([bytes], 'report.pdf', { type: 'application/pdf' })]);
    try {
      const result = await verifyEvidence(bucket, { ...request, request_id: saved.request_id,
        product: { ...request.product, name: '담결 세라 장벽 크림' }, evidence_file_ids: saved.evidence_file_ids }, saved.access_token);
      expect(result).toMatchObject({ status, reviewed_document_ids: saved.evidence_file_ids, errors: [], claim_id: request.claim_id });
      expect(result.comparisons.find(c => c.field === 'endpoint')?.citations[0]).toMatchObject({
        document_id: saved.evidence_file_ids[0], page,
      });
      expect(result.missing_information.length).toBe(status === 'partial' ? 1 : 0);
    } finally {
      const files = await bucket.list({ prefix: 'evidence/' + saved.request_id + '/' });
      await bucket.delete(files.objects.map(f => f.key));
    }
  });

const claim = validateEvidenceVerificationRequest({ ...request, claim_text: '1회 사용 후 피부 탄력 10% 개선' });
const document_id = claim.evidence_file_ids[0];
const page = { document_id, page: 3, status: 'text' as const,
  text: '제품명 ' + request.product.name + '\n시험 제품을 1회 사용한 후 시험 부위의 피부 탄력이 사용 전보다 10% 개선되었다.' };

it('compares conditions and a non-moisture endpoint against the same observation', () => {
  const result = compareEvidence(claim, { pages: [page], errors: [] });
  expect(result.status).toBe('supported');
  expect(result.comparisons.map(c => c.field)).toEqual(['product_identity', 'usage_conditions', 'endpoint']);
  expect(compareEvidence({ ...claim, claim_text: '1회 사용 후 피부 탄력 15% 개선' }, { pages: [page], errors: [] }).status).toBe('mismatch');
  expect(compareEvidence(claim, { pages: [{ ...page, text: page.text.replace('시험 부위', '대조 부위') }], errors: [] }).status).toBe('needs_review');
});

it('preserves read errors and distinguishes unreadable evidence from missing measurements', () => {
  const failure = { stage: 'file_read' as const, document_id: claim.evidence_file_ids[1], code: 'FILE_NOT_FOUND', message: '조회 실패' };
  expect(compareEvidence(claim, { pages: [page], errors: [failure] })).toMatchObject({
    status: 'error', reviewed_document_ids: [document_id], errors: [failure], missing_information: [],
  });
  expect(compareEvidence(claim, { pages: [{ ...page, status: 'needs_ocr', text: '' }], errors: [] })).toMatchObject({
    status: 'needs_review', missing_information: [],
  });
});
