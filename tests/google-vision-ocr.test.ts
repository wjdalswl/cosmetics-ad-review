import { describe, expect, it, vi } from 'vitest';
import { createGoogleVisionOcrProvider, MAX_GOOGLE_VISION_RESPONSE_BYTES } from '../src/ad-review/google-vision-ocr';
import { appendAdImageOcrResult, runAdImageOcr } from '../src/ad-review/ad-image-ocr';
import { getCurrentAnalysisInputs } from '../src/ad-review/input-state';
import { createAdImageOcrFixture } from './helpers/ad-image-ocr-fixture';
import { createGoogleVisionFixture, syntheticPngHeader } from './helpers/google-vision-fixture';

const key = 'synthetic-google-key-for-tests';

function context() { return { signal: new AbortController().signal }; }

function providerFor(body: unknown) {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(body));
  return { provider: createGoogleVisionOcrProvider({ apiKey: key, fetcher }), fetcher };
}

describe('Google Vision HTTP 계약', () => {
  it('고정 URL·헤더 키·원본 base64·문서 OCR·한국어/영어 힌트와 취소 signal을 전송한다', async () => {
    const fixture = createGoogleVisionFixture();
    const before = Uint8Array.from(fixture.image.bytes);
    const { provider, fetcher } = providerFor(fixture.response);
    const callContext = context();
    expect(provider.mode).toBe('live');
    const result = await provider.recognize(fixture.image, callContext);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://vision.googleapis.com/v1/images:annotate');
    expect(String(url)).not.toContain(key);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal: callContext.signal });
    const headers = new Headers(init?.headers);
    expect(headers.get('x-goog-api-key')).toBe(key);
    expect(headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({ requests: [{
      image: { content: btoa(String.fromCharCode(...before)) },
      features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], imageContext: { languageHints: ['ko', 'en'] },
    }] });
    expect(fixture.image.bytes).toEqual(before);
    expect(result).toMatchObject({ width: 1000, height: 500, blocks: [{ text: '120시간 보습*', status: 'available' }] });
  });

  it.each(['', '   ', 'bad\r\nkey', 'bad\u0000key'])('잘못된 키 %j는 네트워크 호출 없이 설정 오류가 된다', async apiKey => {
    const fixture = createGoogleVisionFixture();
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(fixture.response));
    const provider = createGoogleVisionOcrProvider({ apiKey, fetcher });
    await expect(provider.recognize(fixture.image, context())).rejects.toMatchObject({ kind: 'configuration' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('이미지 메타데이터가 잘못되면 HTTP 요청 전에 거부한다', async () => {
    const fixture = createGoogleVisionFixture();
    const { provider, fetcher } = providerFor(fixture.response);
    fixture.image.bytes[0] = 0;
    await expect(provider.recognize(fixture.image, context())).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(fetcher).not.toHaveBeenCalled();
    await expect(provider.recognize({ bytes: syntheticPngHeader(10_000, 4_001), mime_type: 'image/png' }, context()))
      .rejects.toMatchObject({ kind: 'invalid_input' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('Google의 정상 검출 결과도 기존 A 연결부에서는 미확인 문구로만 추가한다', async () => {
    const google = createGoogleVisionFixture();
    const local = createAdImageOcrFixture({ sizeBytes: google.image.bytes.byteLength });
    local.input.bytes = google.image.bytes;
    const { provider } = providerFor(google.response);
    const result = await runAdImageOcr(local.review, local.input, provider);
    expect(result).toMatchObject({ status: 'extracted', source: 'live' });
    if (result.status === 'failed') throw new Error(result.message);
    const updated = appendAdImageOcrResult(local.review, result);
    expect(updated.ad_inputs[0].segments[0].raw_text).toBe('120시간 보습*');
    expect(getCurrentAnalysisInputs(updated)[0]).toMatchObject({ status: 'unconfirmed', analysis_segments: [] });
  });
});

describe('문단·기호·검출된 공백과 위치', () => {
  it('회전된 사각형의 네 꼭짓점을 모두 포함하는 영역을 만든다', async () => {
    const fixture = createGoogleVisionFixture();
    const result = await providerFor(fixture.response).provider.recognize(fixture.image, context());
    expect(result).toMatchObject({ blocks: [{ bounds: { x: 80, y: 50, width: 620, height: 120 } }] });
  });

  it('생략된 x/y는 0으로 읽고 위치 자체가 없으면 null로 보존한다', async () => {
    const fixture = createGoogleVisionFixture();
    const block = fixture.response.responses[0].fullTextAnnotation.pages[0].blocks[0];
    block.paragraphs[0].boundingBox = { vertices: [{}, { x: 100 }, { x: 100, y: 50 }, { y: 50 }] };
    const unknownLocation = structuredClone(block.paragraphs[0]);
    delete unknownLocation.boundingBox;
    block.paragraphs.push(unknownLocation);
    expect(await providerFor(fixture.response).provider.recognize(fixture.image, context())).toMatchObject({ blocks: [
      { bounds: { x: 0, y: 0, width: 100, height: 50 } }, { bounds: null },
    ] });
  });

  it('기호와 명시된 break를 합치고 임의 공백·각주·숫자 정리를 하지 않는다', async () => {
    const fixture = createGoogleVisionFixture();
    const paragraph = fixture.response.responses[0].fullTextAnnotation.pages[0].blocks[0].paragraphs[0];
    paragraph.words = [{ confidence: 0.99, symbols: [
      { text: '  💧12.5%*', confidence: 0.99, property: { detectedBreak: { type: 'SPACE' } } },
      { text: 'A', confidence: 0.99, property: { detectedBreak: { type: 'SURE_SPACE' } } },
      { text: 'B', confidence: 0.99, property: { detectedBreak: { type: 'EOL_SURE_SPACE' } } },
      { text: 'C', confidence: 0.99, property: { detectedBreak: { type: 'LINE_BREAK' } } },
      { text: 'D', confidence: 0.99, property: { detectedBreak: { type: 'HYPHEN' } } },
      { text: 'E', confidence: 0.99, property: { detectedBreak: { type: 'UNKNOWN' } } },
      { text: 'F\t', confidence: 0.99 },
    ] }];
    const result = await providerFor(fixture.response).provider.recognize(fixture.image, context());
    expect(result).toMatchObject({ blocks: [{ text: '  💧12.5%* A B\nC\nD-\nEF\t' }] });
  });

  it('prefix break는 해당 기호 앞에 놓고 단어 사이 공백을 추측하지 않는다', async () => {
    const fixture = createGoogleVisionFixture();
    const paragraph = fixture.response.responses[0].fullTextAnnotation.pages[0].blocks[0].paragraphs[0];
    paragraph.words = [
      { confidence: 0.99, symbols: [{ text: '120', confidence: 0.99 }] },
      { confidence: 0.99, symbols: [{ text: '시간', confidence: 0.99 }] },
      { confidence: 0.99, symbols: [{ text: '*각주', confidence: 0.99, property: { detectedBreak: { type: 'LINE_BREAK', isPrefix: true } } }] },
      { confidence: 0.99, symbols: [{ text: '2배', confidence: 0.99, property: { detectedBreak: { type: 'SPACE', isPrefix: true } } }] },
    ];
    expect(await providerFor(fixture.response).provider.recognize(fixture.image, context()))
      .toMatchObject({ blocks: [{ text: '120시간\n*각주 2배' }] });
  });

  it('본문이 없는 Google 응답의 크기는 업로드 이미지에서 가져온다', async () => {
    const fixture = createGoogleVisionFixture();
    expect(await providerFor({ responses: [{}] }).provider.recognize(fixture.image, context()))
      .toEqual({ width: 1000, height: 500, blocks: [] });
  });
});

describe('임시 신뢰도 기준은 원문을 버리지 않는다', () => {
  it.each(['paragraph', 'word', 'symbol', 'page', 'block'] as const)('%s의 낮은 신뢰도는 해당 문단을 error로 보존한다', async level => {
    const fixture = createGoogleVisionFixture();
    const page = fixture.response.responses[0].fullTextAnnotation.pages[0];
    const block = page.blocks[0];
    const paragraph = block.paragraphs[0];
    const target = level === 'page' ? page : level === 'block' ? block : level === 'paragraph' ? paragraph
      : level === 'word' ? paragraph.words[0] : paragraph.words[0].symbols[0];
    target.confidence = 0.7999;
    expect(await providerFor(fixture.response).provider.recognize(fixture.image, context()))
      .toMatchObject({ blocks: [{ status: 'error', text: '120시간 보습*' }] });
    target.confidence = 0.8;
    expect(await providerFor(fixture.response).provider.recognize(fixture.image, context()))
      .toMatchObject({ blocks: [{ status: 'available', text: '120시간 보습*' }] });
  });

  it.each(['paragraph', 'word', 'symbol'] as const)('%s 신뢰도 누락을 성공으로 추정하지 않는다', async level => {
    const fixture = createGoogleVisionFixture();
    const paragraph = fixture.response.responses[0].fullTextAnnotation.pages[0].blocks[0].paragraphs[0];
    const target = level === 'paragraph' ? paragraph : level === 'word' ? paragraph.words[0] : paragraph.words[0].symbols[0];
    delete target.confidence;
    expect(await providerFor(fixture.response).provider.recognize(fixture.image, context()))
      .toMatchObject({ blocks: [{ status: 'error', text: '120시간 보습*' }] });
  });

  it('선택 항목인 page/block 신뢰도 누락 때문에 문단 신뢰도를 잃지 않는다', async () => {
    const fixture = createGoogleVisionFixture();
    const page = fixture.response.responses[0].fullTextAnnotation.pages[0];
    delete page.confidence;
    delete page.blocks[0].confidence;
    expect(await providerFor(fixture.response).provider.recognize(fixture.image, context()))
      .toMatchObject({ blocks: [{ status: 'available' }] });
  });
});

describe('잘못된 응답·실패·민감 정보', () => {
  it.each([
    ['응답 개수 0', { responses: [] }], ['응답 개수 2', { responses: [{}, {}] }],
    ['응답 배열 누락', {}], ['null 결과', { responses: [null] }],
    ['텍스트는 있으나 페이지 없음', { responses: [{ fullTextAnnotation: { text: '문구' } }] }],
  ])('%s를 정상 빈 결과로 합치지 않는다', async (_label, body) => {
    const fixture = createGoogleVisionFixture();
    await expect(providerFor(body).provider.recognize(fixture.image, context())).rejects.toMatchObject({ kind: 'invalid_response' });
  });

  it.each(['confidence', 'negative-confidence', 'missing-symbol-text', 'bad-polygon', 'outside-polygon', 'dimensions'])('%s 오류를 거부한다', async kind => {
    const fixture = createGoogleVisionFixture();
    const page = fixture.response.responses[0].fullTextAnnotation.pages[0];
    const paragraph = page.blocks[0].paragraphs[0];
    if (kind === 'confidence') paragraph.confidence = 1.1;
    if (kind === 'negative-confidence') paragraph.words[0].confidence = -0.1;
    if (kind === 'missing-symbol-text') paragraph.words[0].symbols[0].text = '';
    if (kind === 'bad-polygon') paragraph.boundingBox!.vertices.pop();
    if (kind === 'outside-polygon') paragraph.boundingBox!.vertices[0].x = 1001;
    if (kind === 'dimensions') page.width = 999;
    await expect(providerFor(fixture.response).provider.recognize(fixture.image, context())).rejects.toMatchObject({ kind: 'invalid_response' });
  });

  it.each(['http', 'annotation', 'network'] as const)('%s 실패의 원격 본문·키를 오류에 노출하지 않는다', async kind => {
    const fixture = createGoogleVisionFixture();
    const privateDetail = `private OCR text and ${key}`;
    const fetcher = vi.fn<typeof fetch>(async () => {
      if (kind === 'network') throw new Error(privateDetail);
      if (kind === 'http') return new Response(privateDetail, { status: 403 });
      return Response.json({ responses: [{ error: { code: 7, message: privateDetail } }] });
    });
    const provider = createGoogleVisionOcrProvider({ apiKey: key, fetcher });
    const error = await provider.recognize(fixture.image, context()).catch(value => value);
    expect(error).toMatchObject({ kind: 'provider' });
    expect(String(error)).not.toContain(privateDetail);
    expect(String(error)).not.toContain(key);
  });

  it('JSON으로 읽을 수 없는 응답을 invalid_response로 반환한다', async () => {
    const fixture = createGoogleVisionFixture();
    const fetcher = vi.fn<typeof fetch>(async () => new Response('not-json-private-body'));
    const provider = createGoogleVisionOcrProvider({ apiKey: key, fetcher });
    const error = await provider.recognize(fixture.image, context()).catch(value => value);
    expect(error).toMatchObject({ kind: 'invalid_response' });
    expect(String(error)).not.toContain('not-json-private-body');
  });
});

describe('응답 바이트 제한과 취소', () => {
  it('Content-Length 초과 응답을 읽기 전에 취소한다', async () => {
    const fixture = createGoogleVisionFixture();
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }), {
      headers: { 'Content-Length': String(MAX_GOOGLE_VISION_RESPONSE_BYTES + 1) },
    });
    const fetcher = vi.fn<typeof fetch>(async () => response);
    await expect(createGoogleVisionOcrProvider({ apiKey: key, fetcher }).recognize(fixture.image, context()))
      .rejects.toMatchObject({ kind: 'invalid_response' });
    expect(cancel).toHaveBeenCalled();
  });

  it('헤더가 없어도 실제 스트림이 제한을 넘으면 읽기를 취소한다', async () => {
    const fixture = createGoogleVisionFixture();
    const cancel = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_GOOGLE_VISION_RESPONSE_BYTES));
        controller.enqueue(new Uint8Array(1));
      }, cancel,
    }));
    const fetcher = vi.fn<typeof fetch>(async () => response);
    await expect(createGoogleVisionOcrProvider({ apiKey: key, fetcher }).recognize(fixture.image, context()))
      .rejects.toMatchObject({ kind: 'invalid_response' });
    expect(cancel).toHaveBeenCalled();
  });

  it('정확히 제한 크기인 정상 JSON 응답은 허용한다', async () => {
    const fixture = createGoogleVisionFixture();
    const json = JSON.stringify({ responses: [{}] });
    const body = json + ' '.repeat(MAX_GOOGLE_VISION_RESPONSE_BYTES - new TextEncoder().encode(json).byteLength);
    const fetcher = vi.fn<typeof fetch>(async () => new Response(body));
    expect(await createGoogleVisionOcrProvider({ apiKey: key, fetcher }).recognize(fixture.image, context()))
      .toEqual({ width: 1000, height: 500, blocks: [] });
  });

  it('이미 취소된 호출은 HTTP 요청을 시작하지 않는다', async () => {
    const fixture = createGoogleVisionFixture();
    const { provider, fetcher } = providerFor(fixture.response);
    const controller = new AbortController();
    controller.abort();
    await expect(provider.recognize(fixture.image, { signal: controller.signal })).rejects.toMatchObject({ kind: 'aborted' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('응답을 읽는 중 취소하면 남은 스트림을 취소하고 aborted로 끝낸다', async () => {
    const fixture = createGoogleVisionFixture();
    const cancel = vi.fn();
    let started!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('{"responses":[')); },
      pull() { started(); }, cancel,
    }));
    const fetcher = vi.fn<typeof fetch>(async () => response);
    const controller = new AbortController();
    const running = createGoogleVisionOcrProvider({ apiKey: key, fetcher }).recognize(fixture.image, { signal: controller.signal });
    await reading;
    controller.abort();
    await expect(running).rejects.toMatchObject({ kind: 'aborted' });
    expect(cancel).toHaveBeenCalled();
  });
});
