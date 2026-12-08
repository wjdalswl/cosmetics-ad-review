import type { EvidenceRequestContext } from '../shared/storage/evidence';
import { extractEvidenceFiles, type EvidencePage } from './extract';

interface Citation {
  document_id: string;
  page: number;
  quote: string;
}

interface Measurement {
  timepoint: string;
  endpoint: string;
  mean: string;
  standard_deviation: string | null;
  unit: string;
  change_percent: string | null;
  p_value: string | null;
  citations: Citation[];
}

export interface StudyFacts {
  document_id: string;
  products: { name: string; citation: Citation }[];
  applications: Citation[];
  measurements: Measurement[];
  review_pages: { page: number; reason: 'needs_ocr' | 'page_error' | 'unrecognized_table' }[];
}

const tableTitle = /^(?:\d+(?:\.\d+)*\.?\s+)?시험 부위\s+(피부 수분량)\s*\((A\.U\.),\s*평균\s*±\s*표준편차(?:,\s*n\s*=\s*\d+)?\)$/;
const columns = /^측정 시점\s+피부 수분량(\s+도포 전 대비 변화율)?(\s+p값 \(도포 전 대비\))?$/;
const row = /^(도포 전|(?:도포\s+)?\d+(?:\.\d+)?\s*(?:분|시간|일)\s*후)\s+(\d+(?:\.\d+)?)\s*±\s*(\d+(?:\.\d+)?)(.*)$/;

function citation(page: EvidencePage, quote: string): Citation {
  return { document_id: page.document_id, page: page.page, quote };
}

function readTable(lines: string[], start: number, page: EvidencePage, facts: StudyFacts, title: RegExpMatchArray) {
  const header = lines[start + 1] ?? '';
  const layout = header.match(columns);
  let count = 0;
  let invalid = !layout;
  for (let i = start + 2; layout && i < lines.length; i++) {
    const cells = lines[i].match(row);
    if (!cells) {
      if (/^(?:도포|\d+\s*(?:시간|분|일))/.test(lines[i])) invalid = true;
      break;
    }
    const tail = cells[4].trim();
    const values = tail ? tail.split(/\s+/) : [];
    const percent = layout[1] ? values.shift() : '-';
    const p = layout[2] ? values.shift() : '-';
    if (values.length || !percent || !p || !/^(?:-|[+-]?\d+(?:\.\d+)?%)$/.test(percent)
        || !/^(?:-|[<>=]?\d+(?:\.\d+)?)$/.test(p)) {
      invalid = true;
      break;
    }
    facts.measurements.push({
      timepoint: cells[1], endpoint: title[1], mean: cells[2], standard_deviation: cells[3],
      unit: title[2], change_percent: percent === '-' ? null : percent, p_value: p === '-' ? null : p,
      citations: [lines[start], header, lines[i]].map(line => citation(page, line)),
    });
    count++;
  }
  if (invalid || count === 0) facts.review_pages.push({ page: page.page, reason: 'unrecognized_table' });
}

// Match completed, quantified application-site observations. Keep original line breaks in citations.
function readNarrative(page: EvidencePage, facts: StudyFacts) {
  const observation = /(?:^|(?<=[.。])\s+)시험 제품 도포\s+(\d+시간)\s*후\s+피부\s*수분\s*량은\s+(\d+(?:\.\d+)?)\s*(A\.U\.)로\s+도포 전보다\s+(\d+(?:\.\d+)?%)\s*(증가|감소)하였다(?:\([^()\n]*?p\s*([<=>]\s*\d+(?:\.\d+)?)\))?/gu;
  for (const match of page.text.matchAll(observation)) {
    facts.measurements.push({
      timepoint: match[1] + ' 후', endpoint: '피부 수분량', mean: match[2], unit: match[3],
      standard_deviation: null, change_percent: (match[5] === '증가' ? '+' : '-') + match[4],
      p_value: match[6]?.replace(/^=/, '').replace(/\s/g, '') ?? null,
      citations: [citation(page, match[0].trim())],
    });
  }
}

/** Return observed rows for a duration claim; a missing match alone cannot establish insufficiency. */
export function findMoistureEvidence(claimText: string, facts: StudyFacts) {
  const claim = claimText.trim().match(/^(\d+)\s*시간\s*보습$/);
  if (!claim) return [];
  return facts.measurements.filter(m => m.timepoint.replace(/\s/g, '') === claim[1] + '시간후');
}

/** Groups by input file UUID so a second report cannot supply a first report's product or units. */
export function structureStudyPages(pages: EvidencePage[]): StudyFacts[] {
  const documents = new Map<string, StudyFacts>();
  for (const page of pages) {
    const facts = documents.get(page.document_id) ?? {
      document_id: page.document_id, products: [], applications: [], measurements: [], review_pages: [],
    } as StudyFacts;
    documents.set(page.document_id, facts);
    if (page.status === 'needs_ocr' || page.status === 'error') {
      facts.review_pages.push({ page: page.page, reason: page.status === 'error' ? 'page_error' : 'needs_ocr' });
    }
    if (page.status !== 'text') continue;
    readNarrative(page, facts);
    const lines = page.text.split(/\r?\n/).map(line => line.trim());
    for (const [index, line] of lines.entries()) {
      const product = line.match(/^시험 제품\s+(.+?)\s*\(처방 번호\s+[^)]+\)$/) ?? line.match(/^제품명\s+(.+)$/);
      if (product) facts.products.push({ name: product[1], citation: citation(page, line) });
      const application = line.match(/(?:시험 제품\s+[\d.]+\s*mg[^.\n]*?시험 부위에\s+\d+회 도포하였다|\d+일간\s+1일\s+\d+회[^.\n]*?시험 부위에 도포하였다)/);
      if (application) facts.applications.push(citation(page, application[0]));
      const title = line.match(tableTitle);
      if (title) readTable(lines, index, page, facts, title);
    }
  }
  return [...documents.values()];
}

export async function readStudyFacts(bucket: R2Bucket, fileIds: string[], context: EvidenceRequestContext) {
  const { pages, errors } = await extractEvidenceFiles(bucket, fileIds, context);
  return { documents: structureStudyPages(pages), errors };
}
