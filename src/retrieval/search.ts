import { validateRegulationSearchRequest } from '../shared/contracts/types';
import { parseRegulationSearchResponse } from '../ad-review/b-responses';
import { buildPublicIndex } from './public';

export function searchRegulations(input: unknown, loadIndex = buildPublicIndex) {
  const request = validateRegulationSearchRequest(input);
  const ids = {request_id: request.request_id, claim_id: request.claim_id};
  try {
    const index = loadIndex();
    if (!index.length) throw new Error('empty index');
    const query = request.claim_text.normalize('NFKC').toLowerCase();
    const ranked = index.filter(row =>
      (!row.productTypes.length || row.productTypes.includes(request.product.type)) &&
      (!row.functionalTypes.length || row.functionalTypes.some(t => request.product.functional_types.some(f => f === t)))
    ).map(row => ({ passage: row.passage, score: row.terms.filter(t => query.includes(t.toLowerCase())).length }))
      .filter(hit => hit.score > 0).sort((a, b) => b.score - a.score);
    const results = ranked.map(hit => hit.passage);
    return parseRegulationSearchResponse({...ids, status: results.length ? 'ok' : 'no_results', results, errors: [],
      limitations: ['등록한 판본과 검색어 범위의 결과입니다. 적용 시점은 원문 확인이 필요합니다.']}, request);
  } catch {
    return parseRegulationSearchResponse({...ids, status: 'error', results: [], limitations: [],
      errors: [{code: 'INDEX_UNAVAILABLE', message: '공개 규정 인덱스를 검색하지 못했습니다.'}]}, request);
  }
}
