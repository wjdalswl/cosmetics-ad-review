import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendAdImageOcrResult, runAdImageOcr, MAX_AD_IMAGE_BYTES, MAX_OCR_BLOCKS, MAX_OCR_TEXT_LENGTH,
  type AdImageOcrProvider, type AdImageOcrResponse, type AdImageOcrResult, type PreparedAdImageOcr,
} from '../src/ad-review/ad-image-ocr';
import { appendDirectInput, confirmInputSegments, getCurrentAnalysisInputs } from '../src/ad-review/input-state';
import { createAdImageOcrFixture, syntheticImageBytes } from './helpers/ad-image-ocr-fixture';

function providerReturning(value: unknown) {
  return { mode: 'mock' as const, recognize: vi.fn(async () => value) };
}

function prepared(result: AdImageOcrResult): PreparedAdImageOcr {
  expect(result.status).not.toBe('failed');
  if (result.status === 'failed') throw new Error(result.message);
  return result;
}

afterEach(() => { vi.useRealTimers(); });

describe('광고 이미지 OCR 결과와 원문', () => {
  it('문구·소수·퍼센트·각주·공백을 보존하고 픽셀 위치를 페이지 좌표로 변환한다', async () => {
    const { review, input, response } = createAdImageOcrFixture();
    response.blocks[0].text = '  💧 12O시간 보습\t';
    const before = structuredClone(review);
    const responseBefore = structuredClone(response);
    const provider = providerReturning(response);
    const result = prepared(await runAdImageOcr(review, input, provider));
    expect(result).toMatchObject({
      status: 'extracted', source: 'mock', request_id: review.application.request_id,
      image: { mime_type: 'image/png', size_bytes: input.bytes.byteLength },
      input: { input_id: input.input_id, file_id: input.file_id },
    });
    expect(result.input.segments.map(segment => segment.raw_text)).toEqual(responseBefore.blocks.map(block => block.text));
    expect(result.input.segments.map(segment => segment.segment_id)).toEqual(['ocr-1', 'ocr-2']);
    expect(result.input.segments[0]).toMatchObject({ page: 1, text_status: 'available', location: { x: 0.1, y: 0.1 } });
    expect(result.input.segments[0].location!.width).toBeCloseTo(0.6);
    expect(result.input.segments[0].location!.height).toBeCloseTo(0.2);
    const bottom = result.input.segments[1].location!;
    expect(bottom.y + bottom.height).toBe(1);
    expect(response).toEqual(responseBefore);
    expect(review).toEqual(before);
    const appended = appendAdImageOcrResult(review, result);
    expect(appended.ad_inputs[0].segments.every(segment => segment.confirmation.status === 'unconfirmed')).toBe(true);
    expect(getCurrentAnalysisInputs(appended)[0]).toMatchObject({ status: 'unconfirmed', analysis_segments: [] });
    result.input.segments[0].raw_text = '반환된 준비 결과만 변경';
    response.blocks[0].text = '공급자 객체만 변경';
    expect(appended.ad_inputs[0].segments[0].raw_text).toBe(responseBefore.blocks[0].text);
    expect(review).toEqual(before);
  });

  it.each([
    ['extracted', [{ text: '문구', status: 'available', bounds: null }]],
    ['partial', [{ text: '확인한 부분', status: 'available', bounds: null }, { text: '읽지 못한 일부', status: 'error', bounds: null }]],
    ['empty', []],
    ['unreadable', [{ text: '', status: 'error', bounds: null }]],
  ] as const)('%s 상태를 판독 실패나 자동 확인으로 합치지 않는다', async (expectedStatus, blocks) => {
    const { review, input } = createAdImageOcrFixture();
    const result = prepared(await runAdImageOcr(review, input, providerReturning({ width: 100, height: 100, blocks })));
    expect(result.status).toBe(expectedStatus);
    expect(result.input.segments.map(segment => ({ text: segment.raw_text, status: segment.text_status, location: segment.location })))
      .toEqual(blocks.map(block => ({ text: block.text, status: block.status, location: null })));
    const appended = appendAdImageOcrResult(review, result);
    expect(getCurrentAnalysisInputs(appended)[0].status).toBe('unconfirmed');
    expect(getCurrentAnalysisInputs(appended)[0].analysis_segments).toEqual([]);
  });

  it('이미지 끝에 닿는 소수 픽셀 영역과 알 수 없는 위치를 보존한다', async () => {
    const { review, input } = createAdImageOcrFixture();
    const response: AdImageOcrResponse = { width: 13, height: 7, blocks: [
      { text: '끝 영역', status: 'available', bounds: { x: 1.25, y: 0.5, width: 11.75, height: 6.5 } },
      { text: '위치 미확인', status: 'available', bounds: null },
    ] };
    const result = prepared(await runAdImageOcr(review, input, providerReturning(response)));
    const location = result.input.segments[0].location!;
    expect(location.x).toBeCloseTo(1.25 / 13);
    expect(location.x + location.width).toBeLessThanOrEqual(1);
    expect(location.y + location.height).toBeLessThanOrEqual(1);
    expect(result.input.segments[1].location).toBeNull();
    expect(() => appendAdImageOcrResult(review, result)).not.toThrow();
  });

  it('공급자가 바이트를 수정해도 호출자 버퍼와 신청 데이터는 바뀌지 않는다', async () => {
    const { review, input, response } = createAdImageOcrFixture();
    const before = structuredClone(review);
    const originalBytes = Uint8Array.from(input.bytes);
    let receivedBytes: Uint8Array | undefined;
    const provider: AdImageOcrProvider = {
      mode: 'live',
      async recognize(image) {
        expect(image.mime_type).toBe('image/png');
        receivedBytes = image.bytes;
        image.bytes.fill(0);
        return response;
      },
    };
    const result = await runAdImageOcr(review, input, provider);
    expect(result).toMatchObject({ status: 'extracted', source: 'live' });
    expect(receivedBytes).not.toBe(input.bytes);
    expect(input.bytes).toEqual(originalBytes);
    expect(review).toEqual(before);
  });
});

describe('이미지 입력 검증은 공급자 호출 전에 수행', () => {
  it.each(['image/png', 'image/jpeg'] as const)('%s 서명·MIME·메타데이터가 맞는 입력만 전달한다', async mime => {
    const { review, input, response } = createAdImageOcrFixture({ mime });
    const provider = providerReturning(response);
    expect(await runAdImageOcr(review, input, provider)).toMatchObject({ status: 'extracted', image: { mime_type: mime } });
    expect(provider.recognize).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['빈 이미지', 0], ['PNG 서명만 존재', 8], ['최대 크기 초과', MAX_AD_IMAGE_BYTES + 1],
  ] as const)('%s는 호출하지 않는다', async (_label, sizeBytes) => {
    const { review, input, response } = createAdImageOcrFixture({ sizeBytes });
    const provider = providerReturning(response);
    expect(await runAdImageOcr(review, input, provider)).toMatchObject({ status: 'failed', kind: 'invalid_input' });
    expect(provider.recognize).not.toHaveBeenCalled();
  });

  it('5 MiB 크기 경계를 허용하고 JPEG 서명만 있는 파일은 거부한다', async () => {
    const valid = createAdImageOcrFixture({ sizeBytes: MAX_AD_IMAGE_BYTES });
    expect(await runAdImageOcr(valid.review, valid.input, providerReturning(valid.response))).toMatchObject({ status: 'extracted' });
    const short = createAdImageOcrFixture({ mime: 'image/jpeg', sizeBytes: 3 });
    const provider = providerReturning(short.response);
    expect(await runAdImageOcr(short.review, short.input, provider)).toMatchObject({ status: 'failed', kind: 'invalid_input' });
    expect(provider.recognize).not.toHaveBeenCalled();
  });

  it.each([
    '다른 서명', 'MIME 불일치', '크기 불일치', '지원하지 않는 MIME', '증빙 파일', '업로드 대기',
    '없는 파일', '잘못된 입력 ID', '이미 존재하는 입력 ID', '다른 신청 파일',
  ])('%s는 공급자를 실행하지 않는다', async problem => {
    let { review, input, response } = createAdImageOcrFixture();
    if (problem === '다른 서명') input.bytes[0] = 0;
    if (problem === 'MIME 불일치') input.bytes = syntheticImageBytes('image/jpeg');
    if (problem === '크기 불일치') review.attachments[0].size_bytes += 1;
    if (problem === '지원하지 않는 MIME') review.attachments[0].mime_type = 'image/gif';
    if (problem === '증빙 파일') input.file_id = review.attachments[1].file_id;
    if (problem === '업로드 대기') review.attachments[0] = {
      ...review.attachments[0], upload_status: 'uploading', storage: null, expires_at: null, error: null,
    };
    if (problem === '없는 파일') input.file_id = 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61';
    if (problem === '잘못된 입력 ID') input.input_id = 'invalid-id';
    if (problem === '이미 존재하는 입력 ID') review = appendDirectInput(review, { input_id: input.input_id, text: '기존 문구' });
    if (problem === '다른 신청 파일') review.attachments[0].request_id = 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61';
    const before = structuredClone(review);
    const provider = providerReturning(response);
    expect(await runAdImageOcr(review, input, provider)).toMatchObject({ status: 'failed', kind: 'invalid_input' });
    expect(provider.recognize).not.toHaveBeenCalled();
    expect(review).toEqual(before);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])('잘못된 제한 시간 %s를 거부한다', async timeoutMs => {
    const { review, input, response } = createAdImageOcrFixture();
    const provider = providerReturning(response);
    expect(await runAdImageOcr(review, input, provider, { timeoutMs })).toMatchObject({ status: 'failed', kind: 'invalid_input' });
    expect(provider.recognize).not.toHaveBeenCalled();
  });
});

describe('공급자 응답 검증', () => {
  const validBlock = { text: '문구', status: 'available', bounds: null };
  const withBlock = (block: unknown) => ({ width: 100, height: 100, blocks: [block] });
  it.each([
    ['누락 응답', undefined], ['배열 응답', []], ['null 응답', null],
    ['0 이미지 너비', { width: 0, height: 100, blocks: [] }],
    ['소수 이미지 너비', { width: 0.5, height: 100, blocks: [] }],
    ['무한 이미지 높이', { width: 100, height: Infinity, blocks: [] }],
    ['안전한 정수 밖 이미지 높이', { width: 100, height: Number.MAX_SAFE_INTEGER + 1, blocks: [] }],
    ['블록 배열 누락', { width: 100, height: 100 }],
    ['희소 블록 배열', { width: 100, height: 100, blocks: Array(1) }],
    ['null 블록', withBlock(null)],
    ['문자열이 아닌 원문', withBlock({ ...validBlock, text: 120 })],
    ['빈 성공 원문', withBlock({ ...validBlock, text: ' \n\t' })],
    ['알 수 없는 상태', withBlock({ ...validBlock, status: 'needs_ocr' })],
    ['위치 누락', withBlock({ text: '문구', status: 'available' })],
    ['음수 위치', withBlock({ ...validBlock, bounds: { x: -1, y: 0, width: 10, height: 10 } })],
    ['0 영역 너비', withBlock({ ...validBlock, bounds: { x: 0, y: 0, width: 0, height: 10 } })],
    ['이미지 밖 영역', withBlock({ ...validBlock, bounds: { x: 90, y: 0, width: 11, height: 10 } })],
    ['무한 영역', withBlock({ ...validBlock, bounds: { x: 0, y: 0, width: Infinity, height: 10 } })],
    ['숫자가 아닌 위치', withBlock({ ...validBlock, bounds: { x: '0', y: 0, width: 10, height: 10 } })],
    ['정규화 시 사라지는 영역', withBlock({ ...validBlock, bounds: { x: 1, y: 0, width: Number.MIN_VALUE, height: 10 } })],
  ])('%s를 정상 추출로 반환하지 않는다', async (_label, response) => {
    const { review, input } = createAdImageOcrFixture();
    const before = structuredClone(review);
    expect(await runAdImageOcr(review, input, providerReturning(response))).toMatchObject({ status: 'failed', kind: 'invalid_response' });
    expect(review).toEqual(before);
  });

  it('블록 수와 전체 원문 길이의 허용 경계·초과를 구분한다', async () => {
    const { review, input } = createAdImageOcrFixture();
    const blocks = Array.from({ length: MAX_OCR_BLOCKS }, () => ({ ...validBlock, text: 'x' }));
    const limitBlocks = await runAdImageOcr(review, input, providerReturning({ width: 100, height: 100, blocks }));
    expect(prepared(limitBlocks).input.segments).toHaveLength(MAX_OCR_BLOCKS);
    expect(await runAdImageOcr(review, input, providerReturning({ width: 100, height: 100, blocks: [...blocks, validBlock] })))
      .toMatchObject({ status: 'failed', kind: 'invalid_response' });
    const textBlocks = [
      { ...validBlock, text: '가'.repeat(MAX_OCR_TEXT_LENGTH / 2) },
      { ...validBlock, text: '나'.repeat(MAX_OCR_TEXT_LENGTH / 2) },
    ];
    expect(await runAdImageOcr(review, input, providerReturning({ width: 100, height: 100, blocks: textBlocks })))
      .toMatchObject({ status: 'extracted' });
    textBlocks[1].text += '!';
    expect(await runAdImageOcr(review, input, providerReturning({ width: 100, height: 100, blocks: textBlocks })))
      .toMatchObject({ status: 'failed', kind: 'invalid_response' });
  });

  it.each(['동기 예외', '비동기 거절'])('%s를 공급자 오류로 표시하고 상세 원문을 노출하지 않는다', async problem => {
    const { review, input } = createAdImageOcrFixture();
    const secretDetail = 'provider-secret-and-private-image-text';
    const provider: AdImageOcrProvider = {
      mode: 'live', recognize() {
        if (problem === '동기 예외') throw new Error(secretDetail);
        return Promise.reject(new Error(secretDetail));
      },
    };
    const result = await runAdImageOcr(review, input, provider);
    expect(result).toMatchObject({ status: 'failed', kind: 'provider', source: 'live' });
    expect(JSON.stringify(result)).not.toContain(secretDetail);
  });
});

describe('취소와 공급자 시간 제한', () => {
  it('이미 취소된 요청은 공급자를 호출하지 않는다', async () => {
    const { review, input, response } = createAdImageOcrFixture();
    const controller = new AbortController();
    controller.abort();
    const provider = providerReturning(response);
    expect(await runAdImageOcr(review, input, provider, { signal: controller.signal }))
      .toMatchObject({ status: 'failed', kind: 'aborted' });
    expect(provider.recognize).not.toHaveBeenCalled();
  });

  it('공급자가 취소를 무시해도 중도 취소를 반환하고 늦은 완료를 반영하지 않는다', async () => {
    const { review, input, response } = createAdImageOcrFixture();
    const before = structuredClone(review);
    const controller = new AbortController();
    let finish!: (value: unknown) => void;
    let providerSignal: AbortSignal | undefined;
    const provider: AdImageOcrProvider = { mode: 'mock', recognize(_image, context) {
      providerSignal = context.signal;
      return new Promise(resolve => { finish = resolve; });
    } };
    const running = runAdImageOcr(review, input, provider, { signal: controller.signal });
    await Promise.resolve();
    expect(providerSignal?.aborted).toBe(false);
    controller.abort();
    const result = await running;
    expect(result).toMatchObject({ status: 'failed', kind: 'aborted' });
    expect(providerSignal?.aborted).toBe(true);
    finish(response);
    await Promise.resolve();
    expect(result).toMatchObject({ status: 'failed', kind: 'aborted' });
    expect(review).toEqual(before);
  });

  it('공급자가 signal을 무시해도 제한 시간에 끝나고 늦은 거절을 처리한다', async () => {
    vi.useFakeTimers();
    const { review, input } = createAdImageOcrFixture();
    let rejectLater!: (reason: Error) => void;
    let providerSignal: AbortSignal | undefined;
    const provider: AdImageOcrProvider = { mode: 'mock', recognize(_image, context) {
      providerSignal = context.signal;
      return new Promise((_resolve, reject) => { rejectLater = reject; });
    } };
    const running = runAdImageOcr(review, input, provider, { timeoutMs: 25 });
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(24);
    expect(providerSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await running).toMatchObject({ status: 'failed', kind: 'timeout' });
    expect(providerSignal?.aborted).toBe(true);
    // 미처리 거절이 발생하면 Vitest가 실패하도록 reject 후 microtask/timer를 진행한다.
    rejectLater(new Error('late provider rejection'));
    await vi.runAllTimersAsync();
    expect(review.ad_inputs).toEqual([]);
  });

  it('정상 완료 뒤의 외부 취소나 타이머가 공급자 signal을 뒤늦게 중단하지 않는다', async () => {
    vi.useFakeTimers();
    const { review, input, response } = createAdImageOcrFixture();
    const controller = new AbortController();
    let providerSignal: AbortSignal | undefined;
    const provider: AdImageOcrProvider = { mode: 'mock', async recognize(_image, context) {
      providerSignal = context.signal;
      return response;
    } };
    expect(await runAdImageOcr(review, input, provider, { timeoutMs: 25, signal: controller.signal }))
      .toMatchObject({ status: 'extracted' });
    controller.abort();
    await vi.advanceTimersByTimeAsync(30);
    expect(providerSignal?.aborted).toBe(false);
  });
});

describe('OCR 결과를 최신 신청에 적용', () => {
  it('OCR 대기 중 다른 입력 수정 이력을 보존하고 결과만 새로 추가한다', async () => {
    const { review, input, response } = createAdImageOcrFixture();
    let finish!: (value: unknown) => void;
    const provider: AdImageOcrProvider = { mode: 'mock', recognize() { return new Promise(resolve => { finish = resolve; }); } };
    const running = runAdImageOcr(review, input, provider);
    await Promise.resolve();
    const otherInputId = 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61';
    let current = appendDirectInput(review, { input_id: otherInputId, text: '다른 광고 원문' });
    current = confirmInputSegments(current, {
      input_id: otherInputId, expected_version: 1, confirmations: [{ segment_id: 'text', text: '다른 광고 확인 문구' }],
      confirmed_at: '2026-12-09T00:01:00.000Z',
    });
    current.application.inquiry = 'OCR 대기 중 추가한 문의';
    const beforeApply = structuredClone(current);
    finish(response);
    const result = prepared(await running);
    const applied = appendAdImageOcrResult(current, result);
    expect(applied.ad_inputs.filter(item => item.input_id === otherInputId)).toEqual(beforeApply.ad_inputs);
    expect(applied.application.inquiry).toBe(beforeApply.application.inquiry);
    expect(applied.ad_inputs).toHaveLength(3);
    expect(applied.ad_inputs.at(-1)).toMatchObject({ input_id: input.input_id, version: 1, source: { kind: 'file', file_id: input.file_id } });
    expect(current).toEqual(beforeApply);
    expect(review.ad_inputs).toEqual([]);
  });

  it('같은 입력의 중복 적용과 다른 신청 적용을 거부한다', async () => {
    const { review, input, response } = createAdImageOcrFixture();
    const result = prepared(await runAdImageOcr(review, input, providerReturning(response)));
    const applied = appendAdImageOcrResult(review, result);
    const before = structuredClone(applied);
    expect(() => appendAdImageOcrResult(applied, result)).toThrow();
    expect(() => appendAdImageOcrResult(review, { ...result, request_id: 'e58c41e2-9ea1-4c28-88af-2aebc95c8f61' })).toThrow();
    expect(applied).toEqual(before);
    expect(review.ad_inputs).toEqual([]);
  });

  it('OCR 후 광고 첨부의 MIME·크기·저장 상태가 바뀌었으면 적용하지 않는다', async () => {
    const fixture = createAdImageOcrFixture();
    const result = prepared(await runAdImageOcr(fixture.review, fixture.input, providerReturning(fixture.response)));
    for (const problem of ['mime', 'size', 'status']) {
      const current = structuredClone(fixture.review);
      if (problem === 'mime') current.attachments[0].mime_type = 'image/jpeg';
      if (problem === 'size') current.attachments[0].size_bytes += 1;
      if (problem === 'status') current.attachments[0] = {
        ...current.attachments[0], upload_status: 'failed', storage: null, expires_at: null, error: '저장 실패',
      };
      expect(() => appendAdImageOcrResult(current, result)).toThrow();
      expect(current.ad_inputs).toEqual([]);
    }
  });
});
