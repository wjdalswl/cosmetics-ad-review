type GoogleSymbol = {
  text: string;
  confidence?: number;
  property?: { detectedBreak?: { type?: string; isPrefix?: boolean } };
};

type GoogleWord = { confidence?: number; symbols: GoogleSymbol[] };

type GoogleParagraph = {
  confidence?: number;
  boundingBox?: { vertices: Array<{ x?: number; y?: number }> };
  words: GoogleWord[];
};

/** PNG IHDR 메타데이터 검사용 바이트입니다. CRC·압축 픽셀을 갖춘 실제 이미지는 아닙니다. */
export function syntheticPngHeader(width = 1000, height = 500): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 2;
  return bytes;
}

/** Google API 전송은 테스트 fetch로 대체합니다. 실제 광고·키·OCR 결과를 포함하지 않습니다. */
export function createGoogleVisionFixture() {
  const paragraph: GoogleParagraph = {
    confidence: 0.99,
    // 기울어진 사각형: 모든 꼭짓점을 포함하면 x80/y50/width620/height120입니다.
    boundingBox: { vertices: [{ x: 100, y: 50 }, { x: 700, y: 70 }, { x: 680, y: 170 }, { x: 80, y: 150 }] },
    words: [
      { confidence: 0.99, symbols: Array.from('120시간', (text, index) => ({
        text, confidence: 0.99,
        ...(index === 4 ? { property: { detectedBreak: { type: 'SPACE' } } } : {}),
      })) },
      { confidence: 0.99, symbols: Array.from('보습*', text => ({ text, confidence: 0.99 })) },
    ],
  };
  const block: { blockType: string; confidence?: number; paragraphs: GoogleParagraph[] } = {
    blockType: 'TEXT', confidence: 0.99, paragraphs: [paragraph],
  };
  const page: { width: number; height: number; confidence?: number; blocks: typeof block[] } = {
    width: 1000, height: 500, confidence: 0.99, blocks: [block],
  };
  const response = { responses: [{ fullTextAnnotation: { pages: [page] } }] };
  return { image: { bytes: syntheticPngHeader(), mime_type: 'image/png' as const }, response };
}
