import { expect, it } from 'vitest';
import { editions } from '../src/retrieval/public/editions';
import { buildPublicIndex } from '../src/retrieval/public';
it('preserves source text and stable positions across revisions', () => {
  const index = buildPublicIndex();
  expect(index.map(r => r.passage.text)).toEqual(editions.flatMap(e => e.units.map(u => u.text)));
  const both = buildPublicIndex([...editions, {...editions[0], id: 'test-revision'}]);
  expect(both.slice(0, index.length)).toEqual(index);
  expect(new Set(both.map(r => r.passage.chunk_id)).size).toBe(both.length);
  expect(() => buildPublicIndex([...editions, ...editions])).toThrow();
  expect(() => buildPublicIndex([{...editions[0], units: [...editions[0].units, ...editions[0].units]}])).toThrow();
});
