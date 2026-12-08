import type { AdSegment, ReviewCase } from '../shared/contracts/review-models';
import { appendExtractedInput } from './input-state';

/** A 광고 이미지 연결부의 임시 정책이며 B의 증빙 PDF 제한과 독립적입니다. */
export const MAX_AD_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_OCR_BLOCKS = 1000;
export const MAX_OCR_TEXT_LENGTH = 100_000;
export const DEFAULT_OCR_TIMEOUT_MS = 30_000;

export type AdImageMime = 'image/png' | 'image/jpeg';

/** 실제 공급자 어댑터는 디코딩·픽셀 수 제한 후 이 형식으로 응답해야 합니다. */
export interface AdImageOcrResponse {
  width: number;
  height: number;
  blocks: Array<{
    text: string;
    status: 'available' | 'error';
    /** OCR에 사용한 이미지의 좌상단 기준 픽셀 좌표. 알 수 없으면 null. */
    bounds: { x: number; y: number; width: number; height: number } | null;
  }>;
}

export interface AdImageOcrProvider {
  mode: 'mock' | 'live';
  recognize(
    image: { bytes: Uint8Array; mime_type: AdImageMime },
    context: { signal: AbortSignal },
  ): Promise<unknown>;
}

export interface PreparedAdImageOcr {
  status: 'extracted' | 'partial' | 'empty' | 'unreadable';
  source: AdImageOcrProvider['mode'];
  request_id: string;
  image: { mime_type: AdImageMime; size_bytes: number };
  input: {
    input_id: string;
    file_id: string;
    segments: Array<Omit<AdSegment, 'confirmation'>>;
  };
}

export type AdImageOcrFailureKind = 'invalid_input' | 'invalid_response' | 'provider' | 'timeout' | 'aborted' | 'configuration';
export interface AdImageOcrFailure {
  status: 'failed';
  source: AdImageOcrProvider['mode'];
  kind: AdImageOcrFailureKind;
  message: string;
}
export type AdImageOcrResult = PreparedAdImageOcr | AdImageOcrFailure;
export type AdImageExtractionResult = {
  status: PreparedAdImageOcr['status'];
  source: AdImageOcrProvider['mode'];
  segments: PreparedAdImageOcr['input']['segments'];
} | AdImageOcrFailure;

const messages: Record<AdImageOcrFailureKind, string> = {
  configuration: 'OCR 서비스 인증 설정이 필요합니다.',
  invalid_input: '5 MiB 이하 PNG·JPEG 광고 이미지와 올바른 입력 정보가 필요합니다.',
  invalid_response: 'OCR 응답의 문구 또는 이미지 위치 형식을 확인할 수 없습니다.',
  provider: 'OCR 호출을 완료하지 못했습니다.',
  timeout: 'OCR 응답 대기 시간을 초과했습니다.',
  aborted: 'OCR 처리를 취소했습니다.',
};

export class AdImageOcrError extends Error {
  constructor(readonly kind: AdImageOcrFailureKind) { super(messages[kind]); }
}

function requireValue(condition: unknown, kind: AdImageOcrFailureKind): asserts condition {
  if (!condition) throw new AdImageOcrError(kind);
}

function imageAttachment(review: ReviewCase, fileId: string, size: number): AdImageMime {
  const file = review.attachments.find(item => item.file_id === fileId);
  requireValue(file && file.request_id === review.application.request_id
    && file.purpose === 'advertisement' && file.upload_status === 'uploaded'
    && file.size_bytes === size && size > 0 && size <= MAX_AD_IMAGE_BYTES
    && (file.mime_type === 'image/png' || file.mime_type === 'image/jpeg'), 'invalid_input');
  return file.mime_type;
}

/** 시그니처만 확인하며 이미지 전체 디코딩·손상 검사를 대신하지 않습니다. */
function matchesSignature(bytes: Uint8Array, mime: AdImageMime): boolean {
  const signature = mime === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  return bytes.length > signature.length && signature.every((value, index) => bytes[index] === value);
}

function object(value: unknown): Record<string, unknown> {
  requireValue(typeof value === 'object' && value !== null && !Array.isArray(value), 'invalid_response');
  return value as Record<string, unknown>;
}

function dimension(value: unknown): number {
  requireValue(typeof value === 'number' && Number.isSafeInteger(value) && value > 0, 'invalid_response');
  return value;
}

function normalizeResponse(value: unknown): Pick<PreparedAdImageOcr, 'status'> & {
  segments: PreparedAdImageOcr['input']['segments'];
} {
  const response = object(value);
  const width = dimension(response.width);
  const height = dimension(response.height);
  requireValue(Array.isArray(response.blocks) && response.blocks.length <= MAX_OCR_BLOCKS, 'invalid_response');
  let totalLength = 0;
  const segments = Array.from(response.blocks, (value, index): Omit<AdSegment, 'confirmation'> => {
    const block = object(value);
    requireValue(typeof block.text === 'string' && (block.status === 'available' || block.status === 'error'), 'invalid_response');
    requireValue(block.status === 'error' || block.text.trim().length > 0, 'invalid_response');
    totalLength += block.text.length;
    requireValue(totalLength <= MAX_OCR_TEXT_LENGTH, 'invalid_response');
    let location: AdSegment['location'] = null;
    if (block.bounds !== null) {
      const bounds = object(block.bounds);
      const { x, y, width: w, height: h } = bounds;
      requireValue(typeof x === 'number' && typeof y === 'number' && typeof w === 'number' && typeof h === 'number'
        && [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0
        && x + w <= width && y + h <= height, 'invalid_response');
      const left = x / width;
      const top = y / height;
      // 양 끝에서 너비를 구해 이미지 끝에 닿는 정상 영역의 반올림 오차를 피합니다.
      location = { x: left, y: top, width: (x + w) / width - left, height: (y + h) / height - top };
      requireValue(location.width > 0 && location.height > 0, 'invalid_response');
    }
    return { segment_id: `ocr-${index + 1}`, page: 1, location, raw_text: block.text, text_status: block.status };
  });
  const available = segments.filter(segment => segment.text_status === 'available').length;
  const status = segments.length === 0 ? 'empty' : available === 0 ? 'unreadable'
    : available === segments.length ? 'extracted' : 'partial';
  return { status, segments };
}

async function callProvider(
  provider: AdImageOcrProvider,
  image: { bytes: Uint8Array; mime_type: AdImageMime },
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<unknown> {
  requireValue(!signal?.aborted, 'aborted');
  const controller = new AbortController();
  let rejectStop!: (reason: AdImageOcrError) => void;
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const stop = (kind: 'timeout' | 'aborted') => {
    rejectStop(new AdImageOcrError(kind));
    controller.abort();
  };
  const onAbort = () => stop('aborted');
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => stop('timeout'), timeoutMs);
  try {
    // 동기 예외와 중단 후 늦게 도착한 resolve/reject도 race에서 처리합니다.
    const work = Promise.resolve().then(() => {
      requireValue(!controller.signal.aborted, signal?.aborted ? 'aborted' : 'timeout');
      return provider.recognize(image, { signal: controller.signal });
    });
    return await Promise.race([work, stopped]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** HTTP 진입점과 신청 연결부가 공유하는 실제 OCR 실행·응답 검증입니다. */
export async function extractAdImageOcr(
  image: { bytes: Uint8Array; mime_type: AdImageMime },
  provider: AdImageOcrProvider,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<AdImageExtractionResult> {
  const source = provider.mode;
  let phase: AdImageOcrFailureKind = 'invalid_input';
  try {
    requireValue(source === 'mock' || source === 'live', 'invalid_input');
    const timeoutMs = options.timeoutMs ?? DEFAULT_OCR_TIMEOUT_MS;
    requireValue(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 2_147_483_647, 'invalid_input');
    requireValue(image.bytes instanceof Uint8Array && image.bytes.byteLength > 0
      && image.bytes.byteLength <= MAX_AD_IMAGE_BYTES
      && (image.mime_type === 'image/png' || image.mime_type === 'image/jpeg'), 'invalid_input');
    requireValue(matchesSignature(image.bytes, image.mime_type), 'invalid_input');
    const bytes = Uint8Array.from(image.bytes);
    phase = 'provider';
    const response = await callProvider(provider, { bytes, mime_type: image.mime_type }, timeoutMs, options.signal);
    phase = 'invalid_response';
    return { ...normalizeResponse(response), source };
  } catch (error) {
    const kind = error instanceof AdImageOcrError ? error.kind : phase;
    return { status: 'failed', source, kind, message: messages[kind] };
  }
}

/**
 * 이미 받은 이미지를 OCR에 전달하는 A 전용 연결부입니다. 저장소·B를 호출하지 않습니다.
 * review 전체 대신 추출 결과를 반환하고, 완료 후 최신 상태에 appendAdImageOcrResult로 반영합니다.
 */
export async function runAdImageOcr(
  review: ReviewCase,
  input: { input_id: string; file_id: string; bytes: Uint8Array },
  provider: AdImageOcrProvider,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<AdImageOcrResult> {
  const source = provider.mode;
  try {
    requireValue(input.bytes instanceof Uint8Array, 'invalid_input');
    const mime = imageAttachment(review, input.file_id, input.bytes.byteLength);
    const prepared: PreparedAdImageOcr = {
      status: 'empty', source, request_id: review.application.request_id,
      image: { mime_type: mime, size_bytes: input.bytes.byteLength },
      input: { input_id: input.input_id, file_id: input.file_id, segments: [] },
    };
    // 기존 ID·신청의 일관성을 외부 호출 전에 검사하며 원본 review는 변경하지 않습니다.
    appendExtractedInput(review, prepared.input);
    const result = await extractAdImageOcr({ bytes: input.bytes, mime_type: mime }, provider, options);
    if (result.status === 'failed') return result;
    return { ...prepared, status: result.status, input: { ...prepared.input, segments: result.segments } };
  } catch (error) {
    const kind = error instanceof AdImageOcrError ? error.kind : 'invalid_input';
    return { status: 'failed', source, kind, message: messages[kind] };
  }
}

/**
 * 최신 상태에 추출 결과만 추가해 OCR 대기 중 다른 입력의 수정 이력을 보존합니다.
 * 호출자는 같은 파일 ID의 원본을 교체하지 않고 저장 시 충돌을 제어해야 합니다.
 */
export function appendAdImageOcrResult(review: ReviewCase, result: PreparedAdImageOcr): ReviewCase {
  requireValue(result.request_id === review.application.request_id, 'invalid_input');
  const mime = imageAttachment(review, result.input.file_id, result.image.size_bytes);
  requireValue(mime === result.image.mime_type, 'invalid_input');
  return appendExtractedInput(review, result.input);
}
