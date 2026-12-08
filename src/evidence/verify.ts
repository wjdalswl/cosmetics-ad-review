import { parseEvidenceVerificationResponse } from '../shared/contracts/responses';
import { validateEvidenceVerificationRequest, type EvidenceVerificationRequest } from '../shared/contracts/types';
import { extractEvidenceFiles, type EvidencePage } from './extract';
import { structureStudyPages, type StudyFacts } from './study';

type Extraction = Awaited<ReturnType<typeof extractEvidenceFiles>>;
type Citation = StudyFacts['products'][number]['citation'];
type Status = 'supported' | 'mismatch' | 'insufficient' | 'needs_review' | 'partial' | 'error';
interface Comparison {
  field: 'product_identity' | 'usage_conditions' | 'measurement_time' | 'endpoint';
  claim_value: string;
  evidence_value: string | null;
  status: Exclude<Status, 'error' | 'partial'>;
  citations: Citation[];
  reason: string;
}

interface Claim {
  metric: string;
  hours?: string;
  applications?: string;
  percent?: string;
  direction: '증가' | '감소' | '개선';
}

function parseClaim(text: string): Claim | undefined {
  const duration = text.match(/^(\d+)\s*시간\s*보습(?:\s*지속)?$/);
  if (duration) return { metric: '피부 수분량', hours: duration[1], direction: '증가' };
  const quantified = text.match(/^(?:(\d+)회 사용 후\s+)?(?:피부\s+)?([가-힣]+)\s+(\d+(?:\.\d+)?)%\s*(증가|감소|개선)$/);
  if (quantified) return { metric: quantified[2], applications: quantified[1], percent: quantified[3],
    direction: quantified[4] as Claim['direction'] };
}

function comparison(field: Comparison['field'], claim: string, status: Comparison['status'],
  reason: string, evidence: string | null = null, citations: Citation[] = []): Comparison {
  return { field, claim_value: claim, status, reason, evidence_value: evidence, citations };
}

function cite(page: EvidencePage, quote: string): Citation {
  return { document_id: page.document_id, page: page.page, quote };
}

function compareReport(req: EvidenceVerificationRequest, claim: Claim | undefined, doc: StudyFacts, pages: EvidencePage[]) {
  const products = [...doc.products];
  const observations = [];
  const schedules = [];
  for (const page of pages.filter(p => p.status === 'text')) {
    for (const m of page.text.matchAll(/시험에는\s+([^()\n]+)\(처방 번호 [^()\n]+\)을 사용하였/g)) {
      products.push({ name: m[1].trim(), citation: cite(page, m[0]) });
    }
    for (const m of page.text.matchAll(/^측정 시점:\s*도포 전, ([^\n]+?), (\d+)시간 후 \(총 \d+회\)$/gm)) {
      schedules.push({ hours: m[2], citation: cite(page, m[0]) });
    }
    // Require the test site, a measured endpoint and a completed result in the same sentence.
    for (const m of page.text.matchAll(/(?:^|(?<=[.。]\s))시험 제품을 (\d+)회 사용한 후 시험 부위의 (?:피부 )?([가-힣]+)[이가은는] (?:사용|도포) 전보다 (\d+(?:\.\d+)?)% (증가|감소|개선)(?:하였다|되었다)\.(?=\s|$)/gm)) {
      observations.push({ applications: m[1], metric: m[2], percent: m[3], direction: m[4], citation: cite(page, m[0]) });
    }
  }
  const same = products.filter(p => p.name === req.product.name);
  const distinct = new Set(products.map(p => p.name));
  const identity = distinct.size > 1 ? 'needs_review' : same.length ? 'supported' : products.length ? 'mismatch' : 'needs_review';
  const results = [comparison('product_identity', req.product.name, identity,
    identity === 'supported' ? '신청 제품명과 시험 제품명이 일치합니다.' : '보고서의 제품 식별 정보를 확인해야 합니다.',
    [...distinct].join(', ') || null, products.map(p => p.citation))];
  if (!claim) {
    results.push(comparison('endpoint', req.claim_text, 'needs_review', '주장의 지표와 조건을 원문에서 확인해야 합니다.'));
    return results;
  }
  if (claim.hours) {
    const rows = doc.measurements.filter(m => m.endpoint === claim.metric);
    const matched = rows.filter(m => m.timepoint.replace(/\s/g, '') === claim.hours + '시간후');
    const limit = schedules.length === 1 && Number(schedules[0].hours) < Number(claim.hours)
      ? schedules[0] : undefined;
    const observed = limit && rows.filter(m => m.timepoint.replace(/\s/g, '') === limit.hours + '시간후');
    const shorter = !matched.length && observed && observed.length > 0 ? observed : undefined;
    const available = shorter || matched;
    results.push(comparison('measurement_time', claim.hours + '시간', matched.length ? 'supported' : shorter ? 'insufficient' : 'needs_review',
      matched.length ? '주장 시점의 측정값을 확인했습니다.' : shorter ? '기재된 측정 일정과 실제 결과가 주장 시점보다 일찍 끝납니다.' : '측정 범위를 확인해야 합니다.',
      available[0]?.timepoint ?? null, shorter && limit ? [limit.citation, ...shorter[0].citations] : matched.flatMap(m => m.citations)));
    const positive = available.length > 0 && available.every(m => m.change_percent !== null && parseFloat(m.change_percent) > 0
      && m.p_value !== null && (/^</.test(m.p_value) ? Number(m.p_value.slice(1)) <= 0.05 : Number(m.p_value) < 0.05));
    results.push(comparison('endpoint', claim.metric, positive ? 'supported' : 'needs_review',
      positive ? '인용한 측정 시점에서 피부 수분량 증가를 확인했습니다.' : '변화 방향과 결과 해석을 확인해야 합니다.',
      available.map(m => m.timepoint + ' ' + m.mean + ' ' + m.unit).join(', ') || null, available.flatMap(m => m.citations)));
  } else {
    const metricRows = observations.filter(o => o.metric === claim.metric);
    const applicable = metricRows.filter(o => !claim.applications || o.applications === claim.applications);
    if (claim.applications) {
      results.push(comparison('usage_conditions', claim.applications + '회 사용', applicable.length ? 'supported' : metricRows.length ? 'mismatch' : 'needs_review',
        '같은 지표의 시험 결과 문장에 기재된 사용 횟수를 대조합니다.',
        metricRows.map(o => o.applications + '회').join(', ') || null, metricRows.map(o => o.citation)));
    }
    const matches = applicable.filter(o => Number(o.percent) === Number(claim.percent) && o.direction === claim.direction);
    const status = !applicable.length ? 'needs_review' : matches.length === applicable.length ? 'supported' : matches.length ? 'needs_review' : 'mismatch';
    results.push(comparison('endpoint', req.claim_text, status, '시험 부위의 실측 변화율과 변화 방향을 주장과 대조합니다.',
      applicable.map(o => o.metric + ' ' + o.percent + '% ' + o.direction).join(', ') || null, applicable.map(o => o.citation)));
  }
  return results;
}

export function compareEvidence(req: EvidenceVerificationRequest, extraction: Extraction) {
  const docs = structureStudyPages(extraction.pages);
  const reports = docs.map(doc => compareReport(req, parseClaim(req.claim_text), doc,
    extraction.pages.filter(p => p.document_id === doc.document_id)));
  // Keep judgments within a report. Mixing another file's product and measurements can fabricate support.
  const relevant = reports.filter(r => r[0].status === 'supported');
  const comparisons = (relevant.length ? relevant : reports).flat();
  const limitations = docs.flatMap(doc => doc.review_pages.map(p => doc.document_id + ' ' + p.page + '쪽: ' + p.reason));
  const statuses = comparisons.map(c => c.status);
  let status: Status;
  if (extraction.errors.length) status = 'error';
  else if (limitations.length || !statuses.length) status = 'needs_review';
  else if (statuses.includes('mismatch')) status = 'mismatch';
  else if (statuses.includes('needs_review')) status = 'needs_review';
  else if (statuses.includes('insufficient')) status = statuses.includes('supported') ? 'partial' : 'insufficient';
  else status = 'supported';
  return { request_id: req.request_id, claim_id: req.claim_id, status,
    reviewed_document_ids: docs.filter(d => extraction.pages.some(p => p.document_id === d.document_id && p.status === 'text')).map(d => d.document_id),
    comparisons, missing_information: comparisons.filter(c => c.status === 'insufficient').map(c => c.claim_value + ' 시점의 측정 결과'),
    limitations, errors: extraction.errors };
}

export async function verifyEvidence(bucket: R2Bucket, input: unknown, accessToken: string) {
  const request = validateEvidenceVerificationRequest(input);
  const extracted = await extractEvidenceFiles(bucket, request.evidence_file_ids, { requestId: request.request_id, accessToken });
  const result = compareEvidence(request, extracted);
  parseEvidenceVerificationResponse(result, request);
  return result;
}
