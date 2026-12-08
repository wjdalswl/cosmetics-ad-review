import { validateReviewCase, type ReviewCase } from '../shared/contracts/review-models';

/** 합성 화면 개발 자료입니다. 파일 업로드·OCR·규정 검사·증빙 판정을 수행하지 않습니다. */
export function createReviewFixture(now: Date = new Date()): ReviewCase {
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  // 기존 A ↔ B 예시의 신청·첫 주장·증빙 UUID를 그대로 사용합니다.
  const requestId = '550e8400-e29b-41d4-a716-446655440000';
  const evidenceIds = ['f73e832d-6e71-4a92-8c9e-1f97d59b83a0', 'e2b492c8-4c13-47d0-a65f-2ec8bc354a91'];
  const advertisementId = 'a73e832d-6e71-4a92-8c9e-1f97d59b83a0';
  const inputId = 'a58c41e2-9ea1-4c28-88af-2aebc95c8f61';
  const claimIds = ['b58c41e2-9ea1-4c28-88af-2aebc95c8f61', 'c58c41e2-9ea1-4c28-88af-2aebc95c8f61'];
  const claimTexts = ['120시간 보습', '산뜻한 사용감'];
  const rawTexts = ['12O시간 보습', '산뜻한 사용감'];
  const fixture: ReviewCase = {
    application: {
      request_id: requestId,
      product: { name: '○○크림', type: 'skin_care', functional_types: ['non_functional'] },
      ad_medium: 'online',
      inquiry: '화면 개발용 합성 신청입니다. 표시 문구와 제출 근거의 연결을 확인하고 싶습니다.',
      functional_submission: { reporting: 'not_applicable', review: 'not_applicable' },
      infant_use: 'unknown',
      principal: { kind: 'session', id: 'synthetic-builder-session' },
      created_at: createdAt,
      status: 'ready',
    },
    attachments: [
      {
        request_id: requestId, file_id: advertisementId, purpose: 'advertisement',
        name: 'synthetic-advertisement.pdf', mime_type: 'application/pdf', size_bytes: 2048,
        upload_status: 'uploaded', storage: { kind: 'builder', key: 'synthetic/ad-design' },
        expires_at: expiresAt, error: null,
      },
      ...evidenceIds.map((fileId, index) => ({
        request_id: requestId, file_id: fileId, purpose: 'evidence' as const,
        name: `synthetic-evidence-${index + 1}.pdf`, mime_type: 'application/pdf', size_bytes: 4096,
        upload_status: 'uploaded' as const,
        storage: { kind: 'r2' as const, key: `evidence/${requestId}/${fileId}.pdf` },
        expires_at: expiresAt, error: null,
      })),
    ],
    ad_inputs: [{
      input_id: inputId, request_id: requestId, version: 1,
      source: { kind: 'file', file_id: advertisementId },
      segments: claimTexts.map((text, index) => ({
        segment_id: `headline-${index + 1}`, page: 1,
        location: { x: 0.1, y: 0.1 + index * 0.2, width: 0.7, height: 0.1 },
        raw_text: rawTexts[index], text_status: 'available',
        confirmation: { status: 'confirmed', text, confirmed_at: createdAt },
      })),
    }],
    claims: claimTexts.map((text, index) => ({
      claim_id: claimIds[index], request_id: requestId, input_id: inputId, input_version: 1,
      segment_id: `headline-${index + 1}`, text,
      original_range: { start: 0, end: rawTexts[index].length },
      confirmed_range: { start: 0, end: text.length },
      rule_ids: [],
      check_items: [{ check_id: `synthetic-check-${index + 1}`, description: '표시 문구의 문맥과 제출 근거 확인' }],
      required_evidence_types: index === 0 ? ['clinical_report'] : [],
      evidence_file_ids: [...evidenceIds],
    })),
    results: claimIds.map((claimId, index) => ({
      result_id: `d58c41e2-9ea1-4c28-88af-2aebc95c8f6${index + 1}`,
      request_id: requestId, claim_id: claimId, input_version: 1,
      state: 'not_checked', severity: null,
      reasons: ['화면 개발용 합성 데이터이며 실제 검토는 수행하지 않았습니다.'],
      response_refs: [], citations: [], revisions: [], recheck_of_result_id: null,
      unknown_items: ['규정 검색 및 증빙 검증 미실행'], rules_as_of: null,
    })),
  };
  validateReviewCase(fixture);
  return fixture;
}
