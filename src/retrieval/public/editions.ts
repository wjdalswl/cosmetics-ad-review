// Curated excerpts of public sources. One unit includes its provisos and exceptions.
export interface RegulationEdition {
  id: string;
  title: string;
  url: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  units: { section: string; page: number | null; text: string; terms: string[]; functionalTypes: string[]; productTypes: string[] }[];
}

export const editions: RegulationEdition[] = [{
  id: 'cosmetics-act-291337', title: '화장품법',
  url: 'https://www.law.go.kr/LSW/lsInfoP.do?ancYnChk=0&chrClsCd=010202&efYd=20261020&lsiSeq=291337',
  effectiveFrom: '2026-10-20', effectiveTo: null,
  units: [{
    section: '제14조제1항', page: null,
    text: '영업자 및 판매자는 자기가 행한 표시ㆍ광고 중 사실과 관련한 사항에 대하여는 이를 실증할 수 있어야 한다.',
    terms: ['보습', '탄력', '시간', '실증', '증가', '감소', '%'], functionalTypes: [], productTypes: [],
  }],
}];
