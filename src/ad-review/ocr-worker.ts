import { secretMatches } from '../shared/storage/evidence';
import {
  AdImageOcrError, extractAdImageOcr, MAX_AD_IMAGE_BYTES,
  type AdImageMime, type AdImageOcrFailureKind, type AdImageOcrProvider,
} from './ad-image-ocr';
import { createGoogleVisionOcrProvider } from './google-vision-ocr';

export interface AdOcrEnv {
  AD_OCR_API_KEY?: string;
  GOOGLE_CLOUD_VISION_API_KEY?: string;
}

interface WorkerOptions {
  fetcher?: typeof fetch;
  /** 테스트에서 외부 OCR 호출을 대체합니다. HTTP 진입점은 live 공급자만 사용합니다. */
  providerFactory?: (options: { apiKey: string; fetcher?: typeof fetch }) => AdImageOcrProvider;
}

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const FAILURE_STATUS: Record<AdImageOcrFailureKind, number> = {
  invalid_input: 400, invalid_response: 502, provider: 502,
  timeout: 504, aborted: 408, configuration: 503,
};

function json(value: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(value, { status, headers: { ...PRIVATE_HEADERS, ...headers } });
}

class HttpError extends Error {
  constructor(readonly status: number, readonly kind: string, message: string) { super(message); }
}

function failure(status: number, kind: string, message: string, headers: Record<string, string> = {}): Response {
  return json({ status: 'failed', source: 'live', kind, message }, status, headers);
}

async function authorize(request: Request, env: AdOcrEnv): Promise<void> {
  const expected = env.AD_OCR_API_KEY;
  if (!expected || expected.length < 32 || expected.length > 512 || /\s/.test(expected)) {
    throw new HttpError(503, 'configuration', '광고 OCR 인증 설정이 필요합니다.');
  }
  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || token.length > 512 || !await secretMatches(token, expected)) {
    throw new HttpError(401, 'unauthorized', '인증 정보를 확인해 주세요.');
  }
}

function imageMime(request: Request): AdImageMime {
  const mime = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (mime !== 'image/png' && mime !== 'image/jpeg') {
    throw new HttpError(415, 'unsupported_media_type', 'PNG 또는 JPEG 원본 바이트를 제출해 주세요.');
  }
  return mime;
}

/** Content-Length가 없거나 작게 지정되어도 읽은 바이트 수로 제한합니다. */
async function imageBytes(request: Request): Promise<Uint8Array> {
  const declared = request.headers.get('Content-Length');
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new HttpError(400, 'invalid_input', '파일 크기 형식을 확인해 주세요.');
    if (Number(declared) > MAX_AD_IMAGE_BYTES) throw new HttpError(413, 'too_large', '이미지는 5 MiB 이하여야 합니다.');
  }
  if (request.signal.aborted) throw new AdImageOcrError('aborted');
  if (!request.body) throw new HttpError(400, 'invalid_input', '이미지 바이트가 필요합니다.');
  const reader = request.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  request.signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (request.signal.aborted) throw new AdImageOcrError('aborted');
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_AD_IMAGE_BYTES) {
        cancel();
        throw new HttpError(413, 'too_large', '이미지는 5 MiB 이하여야 합니다.');
      }
      chunks.push(next.value.slice());
    }
  } catch (error) {
    if (error instanceof HttpError || error instanceof AdImageOcrError) throw error;
    if (request.signal.aborted) throw new AdImageOcrError('aborted');
    throw new HttpError(400, 'invalid_input', '이미지 바이트를 읽지 못했습니다.');
  } finally {
    request.signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
  if (size === 0) throw new HttpError(400, 'invalid_input', '이미지 바이트가 필요합니다.');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/** B·MCP·파일 저장과 분리된 A 전용 광고 이미지 OCR HTTP 진입점입니다. */
export function createAdOcrWorker(options: WorkerOptions = {}) {
  return {
    async fetch(request: Request, env: AdOcrEnv): Promise<Response> {
      try {
        if (new URL(request.url).pathname !== '/api/ad-image/ocr') {
          return failure(404, 'not_found', '요청 경로를 찾을 수 없습니다.');
        }
        if (request.method !== 'POST') {
          return failure(405, 'method_not_allowed', 'POST 요청을 사용해 주세요.', { Allow: 'POST' });
        }
        await authorize(request, env);
        if (!env.GOOGLE_CLOUD_VISION_API_KEY?.trim()) throw new AdImageOcrError('configuration');
        const mime = imageMime(request);
        const bytes = await imageBytes(request);
        const provider = (options.providerFactory ?? createGoogleVisionOcrProvider)({
          apiKey: env.GOOGLE_CLOUD_VISION_API_KEY, fetcher: options.fetcher,
        });
        if (provider.mode !== 'live') throw new AdImageOcrError('configuration');
        const result = await extractAdImageOcr({ bytes, mime_type: mime }, provider, { signal: request.signal });
        if (result.status === 'failed') return json(result, FAILURE_STATUS[result.kind]);
        return json({
          ...result,
          segments: result.segments.map(segment => ({ ...segment, confirmation: { status: 'unconfirmed' } })),
        }, 200);
      } catch (error) {
        if (error instanceof HttpError) {
          return failure(error.status, error.kind, error.message, error.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {});
        }
        if (error instanceof AdImageOcrError) return failure(FAILURE_STATUS[error.kind], error.kind, error.message);
        return failure(500, 'internal', 'OCR 요청을 처리하지 못했습니다.');
      }
    },
  } satisfies ExportedHandler<AdOcrEnv>;
}

export default createAdOcrWorker();
