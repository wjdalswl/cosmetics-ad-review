import { describe, expect, it, vi } from 'vitest';
import {
  AdImageOcrError, MAX_AD_IMAGE_BYTES, type AdImageOcrProvider,
} from '../src/ad-review/ad-image-ocr';
import { createAdOcrWorker, type AdOcrEnv } from '../src/ad-review/ocr-worker';
import { syntheticImageBytes } from './helpers/ad-image-ocr-fixture';
import { createGoogleVisionFixture } from './helpers/google-vision-fixture';

const apiKey = 'synthetic-ad-ocr-secret-at-least-32-characters';
const googleKey = 'synthetic-google-cloud-vision-key';
const env: AdOcrEnv = { AD_OCR_API_KEY: apiKey, GOOGLE_CLOUD_VISION_API_KEY: googleKey };
const url = 'https://ocr.example.test/api/ad-image/ocr';
const response = {
  width: 100, height: 50,
  blocks: [
    { text: ' 12.5%* 보습 ', status: 'available', bounds: { x: 10, y: 5, width: 80, height: 20 } },
    { text: '', status: 'error', bounds: null },
  ],
};

function request(options: {
  body?: BodyInit | null; mime?: string | null; authorization?: string; headers?: Record<string, string>; signal?: AbortSignal;
} = {}): Request {
  const headers = new Headers({ Authorization: options.authorization ?? `Bearer ${apiKey}`, ...options.headers });
  if (options.mime !== null) headers.set('Content-Type', options.mime ?? 'image/png');
  return new Request(url, {
    method: 'POST', headers, body: options.body === undefined ? syntheticImageBytes() : options.body, signal: options.signal,
  });
}

function setup(recognize: AdImageOcrProvider['recognize'] = async () => structuredClone(response)) {
  const provider = { mode: 'live' as const, recognize: vi.fn(recognize) };
  const providerFactory = vi.fn(() => provider);
  return { worker: createAdOcrWorker({ providerFactory }), provider, providerFactory };
}

async function expectFailure(result: Response, status: number, kind: string) {
  expect(result.status).toBe(status);
  expect(result.headers.get('Cache-Control')).toBe('private, no-store');
  expect(result.headers.get('X-Content-Type-Options')).toBe('nosniff');
  const text = await result.text();
  expect(text).not.toContain(apiKey);
  expect(text).not.toContain(googleKey);
  expect(JSON.parse(text)).toMatchObject({ status: 'failed', source: 'live', kind, message: expect.any(String) });
}

describe('A 전용 광고 이미지 OCR HTTP 진입점', () => {
  it('기본 Google 어댑터를 통해 이미지 요청부터 미확인 문구 반환까지 연결한다', async () => {
    const fixture = createGoogleVisionFixture();
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://vision.googleapis.com/v1/images:annotate');
      const headers = new Headers(init.headers);
      expect(headers.get('x-goog-api-key')).toBe(googleKey);
      expect(headers.get('Authorization')).toBeNull();
      const sent = JSON.parse(init.body as string);
      expect(sent.requests[0].features).toEqual([{ type: 'DOCUMENT_TEXT_DETECTION' }]);
      const bytes = Uint8Array.from(atob(sent.requests[0].image.content), character => character.charCodeAt(0));
      expect(bytes).toEqual(fixture.image.bytes);
      expect(init.body).not.toContain(apiKey);
      return Response.json(fixture.response);
    });
    const worker = createAdOcrWorker({ fetcher: fetcher as typeof fetch });
    const result = await worker.fetch(request({ body: fixture.image.bytes }), env);
    expect(result.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await result.json()).toMatchObject({
      source: 'live', status: 'extracted', segments: [{
        raw_text: '120시간 보습*', text_status: 'available', page: 1,
        location: { x: 0.08, y: 0.1 }, confirmation: { status: 'unconfirmed' },
      }],
    });
  });

  it.each(['image/png', 'image/jpeg'] as const)('%s 원본 바이트를 전달하고 모든 반환 구간을 미확인으로 표시한다', async mime => {
    const { worker, provider, providerFactory } = setup();
    const bytes = syntheticImageBytes(mime);
    const result = await worker.fetch(request({ body: bytes, mime }), env);
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('private, no-store');
    expect(result.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(providerFactory).toHaveBeenCalledWith({ apiKey: googleKey, fetcher: undefined });
    expect(provider.recognize).toHaveBeenCalledTimes(1);
    expect(provider.recognize.mock.calls[0][0]).toEqual({ bytes, mime_type: mime });
    expect(provider.recognize.mock.calls[0][0].bytes).not.toBe(bytes);
    const body = await result.json();
    expect(body).toEqual({
      status: 'partial', source: 'live', segments: [
        { segment_id: 'ocr-1', page: 1, raw_text: ' 12.5%* 보습 ', text_status: 'available',
          location: { x: 0.1, y: 0.1, width: 0.8, height: 0.4 }, confirmation: { status: 'unconfirmed' } },
        { segment_id: 'ocr-2', page: 1, raw_text: '', text_status: 'error', location: null,
          confirmation: { status: 'unconfirmed' } },
      ],
    });
    expect(body).not.toHaveProperty('request_id');
    expect(body).not.toHaveProperty('file_id');
    expect(body).not.toHaveProperty('review');
  });

  it.each(['', 'Basic abc', 'Bearer wrong', `Bearer ${'x'.repeat(513)}`])('인증 실패 시 공급자를 만들거나 호출하지 않는다 (%s)', async authorization => {
    const { worker, providerFactory } = setup();
    const result = await worker.fetch(request({ authorization }), env);
    expect(result.headers.get('WWW-Authenticate')).toBe('Bearer');
    await expectFailure(result, 401, 'unauthorized');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'too-short', `${apiKey} invalid`])('서버 인증키 설정이 잘못되면 실패로 닫는다 (%s)', async key => {
    const { worker, providerFactory } = setup();
    await expectFailure(await worker.fetch(request(), { ...env, AD_OCR_API_KEY: key }), 503, 'configuration');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it('Google 인증 설정이 없으면 이미지를 공급자에게 보내지 않는다', async () => {
    const { worker, providerFactory } = setup();
    await expectFailure(await worker.fetch(request(), { ...env, GOOGLE_CLOUD_VISION_API_KEY: '' }), 503, 'configuration');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it.each([null, 'application/pdf', 'application/json', 'image/webp'])('지원하지 않는 Content-Type을 거부한다 (%s)', async mime => {
    const { worker, providerFactory } = setup();
    await expectFailure(await worker.fetch(request({ mime }), env), 415, 'unsupported_media_type');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it('신고 MIME과 이미지 시그니처가 다르면 OCR을 호출하지 않는다', async () => {
    const { worker, provider } = setup();
    await expectFailure(await worker.fetch(request({ body: syntheticImageBytes('image/jpeg') }), env), 400, 'invalid_input');
    expect(provider.recognize).not.toHaveBeenCalled();
  });

  it('5 MiB 경계의 바이트는 공급자까지 전달한다', async () => {
    const { worker, provider } = setup();
    const result = await worker.fetch(request({ body: syntheticImageBytes('image/png', MAX_AD_IMAGE_BYTES) }), env);
    expect(result.status).toBe(200);
    expect(provider.recognize.mock.calls[0][0].bytes.byteLength).toBe(MAX_AD_IMAGE_BYTES);
  });

  it('Content-Length가 한도를 초과하면 본문 처리 전에 거부한다', async () => {
    const { worker, providerFactory } = setup();
    await expectFailure(await worker.fetch(request({ headers: { 'Content-Length': String(MAX_AD_IMAGE_BYTES + 1) } }), env), 413, 'too_large');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it.each([undefined, '1'])('Content-Length=%s여도 스트림 실제 크기를 제한하고 읽기를 중단한다', async declared => {
    const { worker, providerFactory } = setup();
    const cancel = vi.fn();
    let count = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        count += 1;
        controller.enqueue(new Uint8Array(2 * 1024 * 1024));
      },
      cancel,
    });
    const headers = declared ? { 'Content-Length': declared } : undefined;
    await expectFailure(await worker.fetch(request({ body, headers }), env), 413, 'too_large');
    expect(cancel).toHaveBeenCalledOnce();
    expect(count).toBeLessThanOrEqual(4);
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it.each([null, new Uint8Array()])('빈 본문은 OCR 요청으로 처리하지 않는다', async body => {
    const { worker, providerFactory } = setup();
    await expectFailure(await worker.fetch(request({ body }), env), 400, 'invalid_input');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it('읽기 실패 원문과 비밀을 응답에 노출하지 않는다', async () => {
    const { worker, providerFactory } = setup();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error(`${googleKey} private-image`)); } });
    const result = await worker.fetch(request({ body }), env);
    const text = await result.clone().text();
    expect(text).not.toContain('private-image');
    await expectFailure(result, 400, 'invalid_input');
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid_input', 400], ['invalid_response', 502], ['provider', 502],
    ['configuration', 503], ['timeout', 504], ['aborted', 408],
  ] as const)('OCR %s 실패를 HTTP %s로 매핑한다', async (kind, status) => {
    const { worker } = setup(async () => { throw new AdImageOcrError(kind); });
    await expectFailure(await worker.fetch(request(), env), status, kind);
  });

  it('일반 공급자 예외·잘못된 응답을 502로 반환하고 원문을 숨긴다', async () => {
    const throwing = setup(async () => { throw new Error(`${googleKey} private-source-text`); });
    const failed = await throwing.worker.fetch(request(), env);
    expect(await failed.clone().text()).not.toContain('private-source-text');
    await expectFailure(failed, 502, 'provider');
    const malformed = setup(async () => ({ width: 100, height: 50, blocks: [{ text: googleKey }] }));
    await expectFailure(await malformed.worker.fetch(request(), env), 502, 'invalid_response');
  });

  it('HTTP 진입점에 모의 공급자를 연결하면 설정 오류를 반환한다', async () => {
    const recognize = vi.fn(async () => response);
    const worker = createAdOcrWorker({ providerFactory: () => ({ mode: 'mock', recognize }) });
    await expectFailure(await worker.fetch(request(), env), 503, 'configuration');
    expect(recognize).not.toHaveBeenCalled();
  });

  it('업로드 읽기 중 취소되면 스트림과 처리를 중단한다', async () => {
    const { worker, providerFactory } = setup();
    const controller = new AbortController();
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ pull() { started(); }, cancel }, { highWaterMark: 0 });
    const running = worker.fetch(request({ body, signal: controller.signal }), env);
    await reading;
    controller.abort();
    await expectFailure(await running, 408, 'aborted');
    expect(cancel).toHaveBeenCalledOnce();
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it('OCR 대기 중 취소하면 408을 반환하고 늦은 공급자 응답을 반영하지 않는다', async () => {
    const controller = new AbortController();
    let started!: () => void;
    const called = new Promise<void>(resolve => { started = resolve; });
    let release!: (value: unknown) => void;
    let signal: AbortSignal | undefined;
    const { worker } = setup(async (_image, context) => {
      signal = context.signal;
      started();
      return new Promise(resolve => { release = resolve; });
    });
    const running = worker.fetch(request({ signal: controller.signal }), env);
    await called;
    controller.abort();
    const result = await running;
    expect(signal?.aborted).toBe(true);
    await expectFailure(result, 408, 'aborted');
    release(response);
  });

  it('정해진 POST 경로만 노출한다', async () => {
    const { worker, providerFactory } = setup();
    const method = await worker.fetch(new Request(url), env);
    expect(method.headers.get('Allow')).toBe('POST');
    await expectFailure(method, 405, 'method_not_allowed');
    await expectFailure(await worker.fetch(new Request('https://ocr.example.test/api/evidence'), env), 404, 'not_found');
    expect(providerFactory).not.toHaveBeenCalled();
  });
});
