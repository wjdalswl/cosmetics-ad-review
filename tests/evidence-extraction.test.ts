/// <reference types="vite/client" />
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { extractEvidenceFiles, extractEvidencePdf } from '../src/evidence/extract';
import { uploadEvidenceFiles } from '../src/shared/storage/evidence';
import normal from '../evals/dev/evidence/cases/case-01-normal/report.pdf?inline';
import short from '../evals/dev/evidence/cases/case-04-time-insufficient/report.pdf?inline';
import scan from '../evals/dev/evidence/cases/case-08-image-results/report.pdf?inline';
import broken from '../evals/dev/evidence/cases/case-12-corrupted/report.pdf?inline';
import normalExpected from '../evals/dev/evidence/cases/case-01-normal/expected.json';
import shortExpected from '../evals/dev/evidence/cases/case-04-time-insufficient/expected.json';
import scanExpected from '../evals/dev/evidence/cases/case-08-image-results/expected.json';

function bytes(url: string) {
  return Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0)).buffer;
}

it.each([[normal, normalExpected], [short, shortExpected]] as const)(
  'preserves Korean quotes, table values and units on their physical pages', async (url, expected) => {
    const id = crypto.randomUUID();
    const { pages, errors } = await extractEvidencePdf(id, bytes(url));
    expect(errors).toEqual([]);
    expect(pages).toHaveLength(expected.documents[0].pages);
    for (const citation of Object.values(expected.expected_extraction)) {
      const page = pages[citation.page - 1];
      expect(page).toMatchObject({ document_id: id, page: citation.page, status: 'text' });
      expect(page.text.replace(/\s/g, '')).toContain(citation.quote.replace(/\s/g, ''));
    }
  });

it('preserves a blank physical page without requesting OCR', async () => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> >>',
  ];
  let source = '%PDF-1.4\n';
  const entries = ['0000000000 65535 f '];
  for (const [index, object] of objects.entries()) {
    entries.push(source.length.toString().padStart(10, '0') + ' 00000 n ');
    source += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = source.length;
  source += `xref\n0 4\n${entries.join('\n')}\ntrailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const id = crypto.randomUUID();
  const result = await extractEvidencePdf(id, new TextEncoder().encode(source).buffer);
  expect(result).toEqual({ pages: [{ document_id: id, page: 1, status: 'empty', text: '' }], errors: [] });
});

it('marks scanned physical pages for OCR', async () => {
  const { pages, errors } = await extractEvidencePdf(crypto.randomUUID(), bytes(scan));
  expect(errors).toEqual([]);
  expect(pages.filter(p => p.status === 'needs_ocr').map(p => p.page)).toEqual(scanExpected.documents[0].image_pages);
});

it('retains readable R2 files alongside missing and corrupted files', async () => {
  const bucket = (env as unknown as { EVIDENCE_BUCKET: R2Bucket }).EVIDENCE_BUCKET;
  const saved = await uploadEvidenceFiles(bucket, [broken, normal].map(url =>
    new File([bytes(url)], 'synthetic.pdf', { type: 'application/pdf' })));
  const missing = crypto.randomUUID();
  try {
    const { pages, errors } = await extractEvidenceFiles(bucket, [missing, ...saved.evidence_file_ids], {
      requestId: saved.request_id, accessToken: saved.access_token,
    });
    expect(errors).toMatchObject([
      { stage: 'file_read', document_id: missing, code: 'FILE_NOT_FOUND' },
      { stage: 'pdf_parse', document_id: saved.evidence_file_ids[0], code: 'PDF_PARSE_FAILED' },
    ]);
    expect(pages).toHaveLength(normalExpected.documents[0].pages);
    expect(pages.map(p => [p.document_id, p.page, p.status])).toEqual(
      Array.from({ length: normalExpected.documents[0].pages }, (_, index) =>
        [saved.evidence_file_ids[1], index + 1, 'text']),
    );
    for (const citation of Object.values(normalExpected.expected_extraction)) {
      expect(pages[citation.page - 1].text.replace(/\s/g, '')).toContain(citation.quote.replace(/\s/g, ''));
    }
  } finally {
    const files = await bucket.list({ prefix: 'evidence/' + saved.request_id + '/' });
    await bucket.delete(files.objects.map(f => f.key));
  }
});
