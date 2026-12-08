import {
  AdImageOcrError, MAX_AD_IMAGE_BYTES, MAX_OCR_BLOCKS, MAX_OCR_TEXT_LENGTH,
  type AdImageOcrProvider, type AdImageOcrResponse,
} from './ad-image-ocr';
import { readAdImageMetadata } from './image-metadata';

const ENDPOINT = 'https://vision.googleapis.com/v1/images:annotate';
export const MAX_GOOGLE_VISION_RESPONSE_BYTES = 10 * 1024 * 1024;
/** 미검증 임시 표시 기준이며 정확도나 자동 확인 기준이 아닙니다. 모든 문구는 사용자 확인이 필요합니다. */
export const MIN_GOOGLE_VISION_CONFIDENCE = 0.8;

type JsonObject = Record<string, unknown>;
type Dimensions = { width: number; height: number };
type OcrBlock = AdImageOcrResponse['blocks'][number];

// 공급자 구조/경계 정의: https://cloud.google.com/vision/docs/reference/rest/v1/AnnotateImageResponse
// 0 좌표 생략 규칙: https://cloud.google.com/vision/docs/ocr

function requireResponse(condition: unknown): asserts condition {
  if (!condition) throw new AdImageOcrError('invalid_response');
}

function object(value: unknown): JsonObject {
  requireResponse(typeof value === 'object' && value !== null && !Array.isArray(value));
  return value as JsonObject;
}

function list(value: unknown, optional = false): unknown[] {
  if (optional && value === undefined) return [];
  requireResponse(Array.isArray(value));
  return value;
}

function confidence(value: unknown, required: boolean): number {
  // ProtoJSON에서 0이 생략되거나 신뢰도가 없으면 높은 신뢰도로 간주하지 않습니다.
  if (value === undefined) return required ? 0 : 1;
  requireResponse(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1);
  return value;
}

/** Google의 구조적 경계만 복원합니다. 숫자·단위·각주나 공백을 추측/교정/trim하지 않습니다. */
function withDetectedBreak(node: JsonObject, text: string): string {
  if (node.property === undefined) return text;
  const property = object(node.property);
  if (property.detectedBreak === undefined) return text;
  const boundary = object(property.detectedBreak);
  requireResponse(boundary.isPrefix === undefined || typeof boundary.isPrefix === 'boolean');
  let separator: string;
  switch (boundary.type === undefined ? 'UNKNOWN' : boundary.type) {
    case 'UNKNOWN': separator = ''; break;
    case 'SPACE': case 'SURE_SPACE': separator = ' '; break;
    case 'EOL_SURE_SPACE': case 'LINE_BREAK': separator = '\n'; break;
    // 끝줄 하이픈은 symbol.text에 포함되지 않는다고 Google 계약에서 정의합니다.
    case 'HYPHEN': separator = '-\n'; break;
    default: throw new AdImageOcrError('invalid_response');
  }
  return boundary.isPrefix === true ? separator + text : text + separator;
}

function paragraphBounds(value: unknown, dimensions: Dimensions): OcrBlock['bounds'] {
  if (value === undefined) return null;
  const polygon = object(value);
  const normalized = polygon.vertices === undefined;
  const vertices = list(normalized ? polygon.normalizedVertices : polygon.vertices);
  requireResponse(vertices.length === 4);
  const points = vertices.map(value => {
    const vertex = object(value);
    // Google는 x/y가 0일 때 해당 JSON 속성을 생략합니다.
    const x = vertex.x === undefined ? 0 : vertex.x;
    const y = vertex.y === undefined ? 0 : vertex.y;
    requireResponse(typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y));
    requireResponse(normalized || (Number.isSafeInteger(x) && Number.isSafeInteger(y)));
    requireResponse(x >= 0 && y >= 0 && x <= (normalized ? 1 : dimensions.width)
      && y <= (normalized ? 1 : dimensions.height));
    return { x: normalized ? x * dimensions.width : x, y: normalized ? y * dimensions.height : y };
  });
  const left = Math.min(...points.map(point => point.x));
  const top = Math.min(...points.map(point => point.y));
  const right = Math.max(...points.map(point => point.x));
  const bottom = Math.max(...points.map(point => point.y));
  requireResponse(right > left && bottom > top);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function parseParagraph(value: unknown, dimensions: Dimensions, inheritedConfidence: number): OcrBlock {
  const paragraph = object(value);
  let minimum = Math.min(inheritedConfidence, confidence(paragraph.confidence, true));
  const words = list(paragraph.words);
  requireResponse(words.length > 0);
  let text = '';
  for (const value of words) {
    const word = object(value);
    minimum = Math.min(minimum, confidence(word.confidence, true));
    const symbols = list(word.symbols);
    requireResponse(symbols.length > 0);
    let wordText = '';
    for (const value of symbols) {
      const symbol = object(value);
      requireResponse(typeof symbol.text === 'string' && symbol.text.length > 0);
      minimum = Math.min(minimum, confidence(symbol.confidence, true));
      wordText += withDetectedBreak(symbol, symbol.text);
      requireResponse(wordText.length <= MAX_OCR_TEXT_LENGTH);
    }
    text += withDetectedBreak(word, wordText);
    requireResponse(text.length <= MAX_OCR_TEXT_LENGTH);
  }
  text = withDetectedBreak(paragraph, text);
  requireResponse(text.trim().length > 0 && text.length <= MAX_OCR_TEXT_LENGTH);
  return {
    text, status: minimum >= MIN_GOOGLE_VISION_CONFIDENCE ? 'available' : 'error',
    bounds: paragraphBounds(paragraph.boundingBox, dimensions),
  };
}

function parseResponse(value: unknown, dimensions: Dimensions): AdImageOcrResponse {
  const batch = object(value);
  if (batch.error !== undefined) { object(batch.error); throw new AdImageOcrError('provider'); }
  const responses = list(batch.responses);
  requireResponse(responses.length === 1);
  const response = object(responses[0]);
  // 단일 DOCUMENT_TEXT_DETECTION 요청의 오류를 정상/빈 OCR로 바꾸지 않습니다.
  if (response.error !== undefined) { object(response.error); throw new AdImageOcrError('provider'); }
  const result: AdImageOcrResponse = { ...dimensions, blocks: [] };
  if (response.fullTextAnnotation === undefined) {
    requireResponse(response.textAnnotations === undefined || list(response.textAnnotations).length === 0);
    return result; // Google의 정상적인 무문자 응답 responses:[{}].
  }
  const annotation = object(response.fullTextAnnotation);
  requireResponse(annotation.text === undefined || typeof annotation.text === 'string');
  const pages = list(annotation.pages, true);
  requireResponse(pages.length <= 1); // 입력은 PDF/TIFF가 아닌 PNG/JPEG 한 장입니다.
  let textLength = 0;
  for (const value of pages) {
    const page = object(value);
    // 원본과 다른 스케일/방향의 좌표를 조용히 적용하지 않습니다.
    requireResponse(page.width === dimensions.width && page.height === dimensions.height);
    const pageConfidence = confidence(page.confidence, false);
    const blocks = list(page.blocks, true);
    requireResponse(blocks.length <= MAX_OCR_BLOCKS);
    for (const value of blocks) {
      const block = object(value);
      const blockConfidence = Math.min(pageConfidence, confidence(block.confidence, false));
      const paragraphs = list(block.paragraphs, true);
      requireResponse(result.blocks.length + paragraphs.length <= MAX_OCR_BLOCKS);
      for (const paragraph of paragraphs) {
        const parsed = parseParagraph(paragraph, dimensions, blockConfidence);
        textLength += parsed.text.length;
        requireResponse(textLength <= MAX_OCR_TEXT_LENGTH);
        result.blocks.push(parsed);
      }
    }
  }
  requireResponse(result.blocks.length > 0 || annotation.text === undefined || annotation.text.trim().length === 0);
  return result;
}

function cancelBody(response: Response): void {
  // 오류 원문을 읽지 않고 연결을 정리합니다. 정리 실패가 원래 오류 분류를 덮지 않습니다.
  void response.body?.cancel().catch(() => {});
}

async function boundedJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get('Content-Length');
  if (length !== null && Number(length) > MAX_GOOGLE_VISION_RESPONSE_BYTES) {
    cancelBody(response);
    throw new AdImageOcrError('invalid_response');
  }
  requireResponse(response.body !== null);
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0;
  let text = '';
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  try {
    while (true) {
      if (signal.aborted) throw new AdImageOcrError('aborted');
      const chunk = await reader.read();
      if (signal.aborted) throw new AdImageOcrError('aborted');
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_GOOGLE_VISION_RESPONSE_BYTES) throw new AdImageOcrError('invalid_response');
      try { text += decoder.decode(chunk.value, { stream: true }); }
      catch { throw new AdImageOcrError('invalid_response'); }
    }
    try { text += decoder.decode(); }
    catch { throw new AdImageOcrError('invalid_response'); }
  } catch (error) {
    cancel();
    if (signal.aborted) throw new AdImageOcrError('aborted');
    if (error instanceof AdImageOcrError) throw error;
    throw new AdImageOcrError('provider');
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
  try { return JSON.parse(text); }
  catch { throw new AdImageOcrError('invalid_response'); }
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  // 큰 이미지에서 함수 인자 수 한도를 넘기지 않습니다. Node Buffer가 필요 없습니다.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/** 실제 Google REST 호출용 어댑터. 인증 키는 서버 설정에서만 주입하며 자동 재시도하지 않습니다. */
export function createGoogleVisionOcrProvider(options: {
  apiKey?: string;
  fetcher?: typeof fetch;
}): AdImageOcrProvider {
  const fetcher = options.fetcher ?? fetch;
  return {
    mode: 'live',
    async recognize(image, { signal }): Promise<AdImageOcrResponse> {
      if (typeof options.apiKey !== 'string' || options.apiKey.length === 0 || /[^\x21-\x7e]/.test(options.apiKey)) {
        throw new AdImageOcrError('configuration');
      }
      if (signal.aborted) throw new AdImageOcrError('aborted');
      if (!(image.bytes instanceof Uint8Array) || image.bytes.byteLength === 0 || image.bytes.byteLength > MAX_AD_IMAGE_BYTES) {
        throw new AdImageOcrError('invalid_input');
      }
      const dimensions = readAdImageMetadata(image.bytes, image.mime_type);
      let response: Response;
      try {
        response = await fetcher(ENDPOINT, {
          method: 'POST', redirect: 'error', signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
          body: JSON.stringify({ requests: [{
            image: { content: base64(image.bytes) },
            features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
            imageContext: { languageHints: ['ko', 'en'] },
          }] }),
        });
      } catch {
        throw new AdImageOcrError(signal.aborted ? 'aborted' : 'provider');
      }
      if (signal.aborted) { cancelBody(response); throw new AdImageOcrError('aborted'); }
      if (!response.ok) { cancelBody(response); throw new AdImageOcrError('provider'); }
      return parseResponse(await boundedJson(response, signal), dimensions);
    },
  };
}
