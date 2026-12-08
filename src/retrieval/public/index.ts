import { editions, type RegulationEdition } from './editions';

/** Rebuild from reviewed public editions. No application storage or file IDs are accessible here. */
export function buildPublicIndex(sources: RegulationEdition[] = editions) {
  const ids = new Set<string>();
  return sources.flatMap(source => {
    if (ids.has(source.id) || !source.id.trim() || !source.units.length) throw new Error('중복 또는 빈 판본');
    ids.add(source.id);
    const locations = new Set<string>();
    return source.units.map(unit => {
      const key = JSON.stringify([source.id, unit.section, unit.page]);
      if (locations.has(key) || !unit.text.trim() || (!unit.section.trim() && !unit.page)
          || (unit.page !== null && (!Number.isSafeInteger(unit.page) || unit.page < 1))) {
        throw new Error('구절 위치 중복 또는 원문·위치 오류');
      }
      locations.add(key);
      return { terms: unit.terms, functionalTypes: unit.functionalTypes, productTypes: unit.productTypes,
        passage: { chunk_id: key, document_id: source.id, text: unit.text, section: unit.section,
          page: unit.page, source_title: source.title, source_url: source.url,
          effective_from: source.effectiveFrom, effective_to: source.effectiveTo } };
    });
  });
}
