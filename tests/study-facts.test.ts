/// <reference types="vite/client" />
import { expect, it } from 'vitest';
import { extractEvidencePdf } from '../src/evidence/extract';
import { findMoistureEvidence, structureStudyPages } from '../src/evidence/study';
import normal from '../evals/dev/evidence/cases/case-01-normal/report.pdf?inline';
import short from '../evals/dev/evidence/cases/case-04-time-insufficient/report.pdf?inline';
import noPercent from '../evals/dev/evidence/cases/case-05-unit-percent-missing/report.pdf?inline';
import noP from '../evals/dev/evidence/cases/case-07-significance-missing/report.pdf?inline';
import ambiguous from '../evals/dev/evidence/cases/case-10-ambiguous-table/report.pdf?inline';
import repeated from '../evals/dev/evidence/cases/case-03-usage-mismatch/report.pdf?inline';

import narrative from '../evals/dev/evidence/cases/case-13-narrative-report/report.pdf?inline';
import expected from '../evals/dev/evidence/cases/case-13-narrative-report/expected.json';

async function pages(url: string) {
  const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0)).buffer;
  const result = await extractEvidencePdf(crypto.randomUUID(), bytes);
  expect(result.errors).toEqual([]);
  return result.pages;
}

it('keeps products and observed test-site measurements with their own file and verbatim page evidence', async () => {
  const input = [...await pages(normal), ...await pages(short)];
  const [full, limited] = structureStudyPages(input);
  expect(full.products[0].name).toBe('담결 세라 장벽 크림');
  expect(full.applications[0].quote).toContain('1회 도포하였다');
  expect(full.measurements).toHaveLength(7);
  expect(full.measurements.at(-1)).toMatchObject({ timepoint: '120시간 후', endpoint: '피부 수분량',
    mean: '36.2', standard_deviation: '3.8', unit: 'A.U.', change_percent: '+13.0%', p_value: '<0.001' });
  expect(limited.measurements.at(-1)?.timepoint).toBe('48시간 후');
  for (const doc of [full, limited]) {
    expect(doc.review_pages).toEqual([]);
    for (const c of doc.measurements.flatMap(m => m.citations)) {
      expect(c.document_id).toBe(doc.document_id);
      expect(input.find(p => p.document_id === c.document_id && p.page === c.page)?.text).toContain(c.quote);
    }
  }
});

it('keeps omitted columns unknown and distinguishes repeated use', async () => {
  const [percent, significance, repeat] = structureStudyPages([
    ...await pages(noPercent), ...await pages(noP), ...await pages(repeated),
  ]);
  expect(percent.measurements.at(-1)).toMatchObject({ change_percent: null, p_value: '<0.001' });
  expect(significance.measurements.at(-1)).toMatchObject({ change_percent: '+13.0%', p_value: null });
  expect(repeat.applications[0].quote).toContain('5일간 1일 2회');
});

it('flags an ambiguous table and scanned pages without inventing measurements', async () => {
  const input = await pages(ambiguous);
  const [doc] = structureStudyPages([...input, { ...input[0], page: 99, status: 'needs_ocr', text: '' }]);
  expect(doc.measurements).toEqual([]);
  expect(doc.review_pages).toEqual([{page: 4, reason: 'unrecognized_table'}, {page: 99, reason: 'needs_ocr'}]);
});


it.each([[normal, 4], [narrative, 2], [short, null]] as const)(
  'locates the same duration claim independently in each report', async (url, pageNumber) => {
    const input = await pages(url);
    const [facts] = structureStudyPages(input);
    const matches = findMoistureEvidence(expected.request.claim_text, facts);
    if (pageNumber === null) {
      expect(matches).toEqual([]);
      expect(facts.measurements.some(m => m.timepoint === '48시간 후')).toBe(true);
      return;
    }
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ mean: '36.2', unit: 'A.U.', change_percent: '+13.0%', p_value: '<0.001' });
    for (const citation of matches[0].citations) {
      expect(citation).toMatchObject({ document_id: input[0].document_id, page: pageNumber });
      expect(input[pageNumber - 1].text).toContain(citation.quote);
    }
  });

it('checks every narrative fixture quote against its expected physical page', async () => {
  const input = await pages(narrative);
  expect(input).toHaveLength(expected.documents[0].pages);
  const citations = [...Object.values(expected.expected_extraction), ...expected.expected_comparisons.flatMap(c => c.citations)];
  for (const citation of citations) {
    expect(input[citation.page - 1].text.replace(/\s/g, '')).toContain(citation.quote.replace(/\s/g, ''));
  }
});

it('does not read a planned timepoint or control-site observation as a measured application-site result', () => {
  const [facts] = structureStudyPages([{ document_id: 'sample', page: 1, status: 'text',
    text: '시험 제품 도포 120시간 후 피부 수분량을 측정할 예정이다. 무도포 대조 부위의 피부 수분량은 120시간 후 32.0 A.U.였다.' }]);
  expect(findMoistureEvidence('120시간 보습', facts)).toEqual([]);
});
