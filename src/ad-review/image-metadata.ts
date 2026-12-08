import { AdImageOcrError, MAX_AD_IMAGE_BYTES, type AdImageMime } from './ad-image-ocr';

/** 공급자 호출 전 자원 제한입니다. 파일 전체 디코딩·손상 검사는 공급자가 수행합니다. */
export const MAX_AD_IMAGE_PIXELS = 40_000_000;

function invalid(): never { throw new AdImageOcrError('invalid_input'); }

function dimensions(width: number, height: number): { width: number; height: number } {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0
    || width * height > MAX_AD_IMAGE_PIXELS) invalid();
  return { width, height };
}

/** PNG IHDR와 JPEG SOF의 원시 크기를 읽습니다. 회전이나 이미지를 재인코딩하지 않습니다. */
export function readAdImageMetadata(bytes: Uint8Array, mime: AdImageMime): { width: number; height: number } {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_AD_IMAGE_BYTES) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === 'image/png') {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 33 || !signature.every((byte, index) => bytes[index] === byte)
      || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) invalid();
    return dimensions(view.getUint32(16), view.getUint32(20));
  }
  if (mime !== 'image/jpeg' || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) invalid();
  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) invalid();
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) invalid();
    const marker = bytes[offset++];
    if (marker === 0 || marker === 0xd8 || marker === 0xd9 || marker === 0xda) invalid();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) invalid();
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) invalid();
    if (startOfFrame.has(marker)) {
      if (length < 8) invalid();
      const components = bytes[offset + 7];
      if (components === 0 || length !== 8 + 3 * components) invalid();
      return dimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
    }
    offset += length;
  }
  return invalid();
}
