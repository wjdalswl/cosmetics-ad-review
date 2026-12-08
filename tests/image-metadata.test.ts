import { describe, expect, it } from 'vitest';
import { AdImageOcrError, MAX_AD_IMAGE_BYTES, type AdImageMime } from '../src/ad-review/ad-image-ocr';
import { MAX_AD_IMAGE_PIXELS, readAdImageMetadata } from '../src/ad-review/image-metadata';

/** 크기 헤더 검사용 바이트입니다. 완전히 디코딩 가능한 이미지 fixture가 아닙니다. */
function png(width = 100, height = 50): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 2;
  return bytes;
}

function jpeg(width = 100, height = 50, frame = 0xc0): Uint8Array {
  return Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe1, 0, 6, 0, 0, 0, 0,
    0xff, frame, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0,
    0xff, 0xd9,
  ]);
}

function expectInvalid(bytes: Uint8Array, mime: AdImageMime) {
  try { readAdImageMetadata(bytes, mime); }
  catch (error) {
    expect(error).toBeInstanceOf(AdImageOcrError);
    expect(error).toMatchObject({ kind: 'invalid_input' });
    return;
  }
  throw new Error('잘못된 이미지 메타데이터를 허용했습니다.');
}

describe('광고 이미지 픽셀 크기 사전 검사', () => {
  it('PNG IHDR의 원시 크기를 읽고 바이트를 변경하지 않는다', () => {
    const bytes = png();
    const before = bytes.slice();
    expect(readAdImageMetadata(bytes, 'image/png')).toEqual({ width: 100, height: 50 });
    expect(bytes).toEqual(before);
  });

  it.each([0xc0, 0xc2])('JPEG APP 구간 이후 SOF %s의 크기를 읽는다', frame => {
    expect(readAdImageMetadata(jpeg(640, 480, frame), 'image/jpeg')).toEqual({ width: 640, height: 480 });
  });

  it.each(['image/png', 'image/jpeg'] as const)('byteOffset이 있는 %s 뷰에서도 정확한 크기를 읽는다', mime => {
    const original = mime === 'image/png' ? png() : jpeg();
    const carrier = new Uint8Array(original.length + 9);
    carrier.set(original, 4);
    expect(readAdImageMetadata(carrier.subarray(4, 4 + original.length), mime)).toEqual({ width: 100, height: 50 });
  });

  it('40 MP 경계는 허용하고 경계를 넘는 이미지는 거부한다', () => {
    expect(MAX_AD_IMAGE_PIXELS).toBe(40_000_000);
    expect(readAdImageMetadata(png(8000, 5000), 'image/png')).toEqual({ width: 8000, height: 5000 });
    expect(readAdImageMetadata(jpeg(8000, 5000), 'image/jpeg')).toEqual({ width: 8000, height: 5000 });
    expectInvalid(png(8000, 5001), 'image/png');
    expectInvalid(jpeg(8000, 5001), 'image/jpeg');
  });

  it.each([[0, 50], [100, 0]])('가로·세로가 0인 이미지 %s×%s를 거부한다', (width, height) => {
    expectInvalid(png(width, height), 'image/png');
    expectInvalid(jpeg(width, height), 'image/jpeg');
  });

  it('MIME 불일치, 빈 파일, 바이트 크기 한도 초과를 거부한다', () => {
    expectInvalid(png(), 'image/jpeg');
    expectInvalid(jpeg(), 'image/png');
    expectInvalid(new Uint8Array(), 'image/png');
    const tooLarge = new Uint8Array(MAX_AD_IMAGE_BYTES + 1);
    tooLarge.set(png());
    expectInvalid(tooLarge, 'image/png');
  });

  it('PNG의 잘린 헤더·잘못된 IHDR 길이·이름·시그니처를 거부한다', () => {
    expectInvalid(png().subarray(0, 32), 'image/png');
    for (const offset of [0, 11, 12]) {
      const bytes = png();
      bytes[offset] ^= 1;
      expectInvalid(bytes, 'image/png');
    }
  });

  it('JPEG SOF 이전 EOF·SOS·잘린 구간·잘못된 길이를 거부한다', () => {
    const cases = [
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xda]),
      new Uint8Array([0xff, 0xd8, 0xff]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 1]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 100]),
      jpeg().subarray(0, 20),
    ];
    for (const bytes of cases) expectInvalid(bytes, 'image/jpeg');
  });

  it('JPEG 구성 요소 개수와 SOF 길이가 맞지 않으면 거부한다', () => {
    for (const count of [0, 2]) {
      const bytes = jpeg();
      bytes[19] = count;
      expectInvalid(bytes, 'image/jpeg');
    }
  });

  it('JPEG의 채움 바이트·독립 마커 뒤에서도 SOF를 찾는다', () => {
    const frame = jpeg().subarray(10);
    const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xff, 0x01, 0xff, 0xd0, ...frame]);
    expect(readAdImageMetadata(bytes, 'image/jpeg')).toEqual({ width: 100, height: 50 });
  });
});
