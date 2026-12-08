import { it, expect } from 'vitest';
import { searchRegulations } from '../src/retrieval/search';
import request from '../src/shared/contracts/regulation-search-request.example.json';
import { buildPublicIndex } from '../src/retrieval/public';
it('returns an attributed result, a genuine miss or an index error', () => {
  const hit = searchRegulations(request);
  expect(hit.results[0].section).toBe('제14조제1항');
  expect(hit.claim_id).toBe(request.claim_id);
  expect(searchRegulations({...request, claim_text:'포장 디자인'}).status).toBe('no_results');
  expect(searchRegulations(request, () => []).status).toBe('error');
  expect(searchRegulations(request, () => buildPublicIndex().map(row => ({...row, functionalTypes:['whitening']}))).status).toBe('no_results');
});
