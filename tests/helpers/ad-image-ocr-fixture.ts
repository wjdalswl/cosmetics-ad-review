import { createReviewFixture } from '../../src/ad-review/review-fixture';
import type { AdImageMime, AdImageOcrResponse } from '../../src/ad-review/ad-image-ocr';

/** 서명 검사만 위한 합성 바이트입니다. 실제로 디코딩하거나 OCR할 수 있는 이미지가 아닙니다. */
export function syntheticImageBytes(mime: AdImageMime = 'image/png', sizeBytes = 32): Uint8Array {
  const signature = mime === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  const bytes = new Uint8Array(sizeBytes);
  bytes.set(signature.slice(0, sizeBytes));
  return bytes;
}

/** 실제 파일 업로드와 OCR을 수행하지 않는 연결부 테스트용 메타데이터와 공급자 응답입니다. */
export function createAdImageOcrFixture(options: { mime?: AdImageMime; sizeBytes?: number } = {}) {
  const mime = options.mime ?? 'image/png';
  const bytes = syntheticImageBytes(mime, options.sizeBytes ?? 32);
  const review = createReviewFixture(new Date('2026-12-09T00:00:00.000Z'));
  const inputId = review.ad_inputs[0].input_id;
  review.ad_inputs = [];
  review.claims = [];
  review.results = [];
  review.application.status = 'draft';
  const advertisement = review.attachments[0];
  advertisement.name = mime === 'image/png' ? 'synthetic-advertisement.png' : 'synthetic-advertisement.jpg';
  advertisement.mime_type = mime;
  advertisement.size_bytes = bytes.byteLength;
  if (advertisement.storage) advertisement.storage.key = 'synthetic/ad-image';
  const response: AdImageOcrResponse = {
    width: 1000,
    height: 500,
    blocks: [
      { text: '12O시간 보습', status: 'available', bounds: { x: 100, y: 50, width: 600, height: 100 } },
      { text: '  피부 수분량 12.5%*\n*1일 2회 사용 시, 개인차 있음.  ', status: 'available',
        bounds: { x: 100, y: 350, width: 800, height: 150 } },
    ],
  };
  return { review, input: { input_id: inputId, file_id: advertisement.file_id, bytes }, response };
}
