/** A owns file storage. B receives PDF bytes without needing R2 keys or credentials. */
export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_RETENTION_DAYS = 7;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{64}$/;

export class EvidenceStorageError extends Error {
  constructor(public readonly code: string, public readonly status: number, message: string) {
    super(message);
    this.name = 'EvidenceStorageError';
  }
}

export interface EvidenceRequestContext {
  requestId: string;
  /** A keeps this capability in the current application context; it is not a file ID. */
  accessToken: string;
}

export interface EvidenceUploadResult {
  request_id: string;
  evidence_file_ids: string[];
  files: { file_id: string; name: string; size_bytes: number }[];
  expires_at: string;
  access_token: string;
}

interface Manifest {
  version: 1;
  requestId: string;
  accessTokenHash: string;
  createdAt: string;
  expiresAt: string;
  files: EvidenceUploadResult['files'];
}

export function requireUuid(value: string): string {
  if (!UUID_V4.test(value)) {
    throw new EvidenceStorageError('INVALID_ID', 400, 'UUID v4 형식의 ID가 필요합니다.');
  }
  return value.toLowerCase();
}

export function retentionDays(value: string | undefined): number {
  const days = value === undefined ? DEFAULT_RETENTION_DAYS : Number(value);
  if (!Number.isInteger(days) || days < 1 || days > 30) {
    throw new EvidenceStorageError('INVALID_CONFIGURATION', 503, '파일 보관 기간 설정을 확인해 주세요.');
  }
  return days;
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function digest(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Compare fixed-length hashes without short-circuiting on a matching prefix. */
export async function secretMatches(provided: string, expected: string): Promise<boolean> {
  const [left, right] = await Promise.all([digest(provided), digest(expected)]);
  return hashesMatch(left, right);
}

function hashesMatch(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

async function validateFiles(files: File[]): Promise<void> {
  if (files.length < 1 || files.length > MAX_FILES) {
    throw new EvidenceStorageError('INVALID_FILE_COUNT', 400, '증빙 PDF는 1~4개를 제출해 주세요.');
  }
  for (const file of files) {
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf') ||
        file.name.length > 255 || /[\u0000-\u001f\u007f/\\]/.test(file.name) ||
        file.type.toLowerCase() !== 'application/pdf') {
      throw new EvidenceStorageError('INVALID_FILE_TYPE', 400, 'PDF 파일만 제출할 수 있습니다.');
    }
    if (file.size === 0) {
      throw new EvidenceStorageError('EMPTY_FILE', 400, '빈 파일은 제출할 수 없습니다.');
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new EvidenceStorageError('FILE_TOO_LARGE', 413, 'PDF 한 개는 최대 10 MiB입니다.');
    }
    const header = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
    if (header !== '%PDF-') {
      throw new EvidenceStorageError('INVALID_PDF_HEADER', 400, 'PDF 헤더를 확인할 수 없습니다.');
    }
  }
}

/** One immutable batch per submission avoids append races and publishes the manifest last. */
export async function uploadEvidenceFiles(
  bucket: R2Bucket,
  files: File[],
  options: { retentionDays?: number; now?: Date } = {},
): Promise<EvidenceUploadResult> {
  const days = retentionDays(String(options.retentionDays ?? DEFAULT_RETENTION_DAYS));
  await validateFiles(files);
  const createdAt = options.now ?? new Date();
  const expiresAt = new Date(createdAt.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  const requestId = crypto.randomUUID();
  const accessToken = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const metadata = files.map(file => ({ file_id: crypto.randomUUID(), name: file.name, size_bytes: file.size }));
  const manifest: Manifest = {
    version: 1, requestId, accessTokenHash: await digest(accessToken),
    createdAt: createdAt.toISOString(), expiresAt, files: metadata,
  };
  const prefix = `evidence/${requestId}/`;
  const attemptedKeys: string[] = [];
  try {
    for (let index = 0; index < files.length; index++) {
      const key = `${prefix}${metadata[index].file_id}.pdf`;
      // Include an attempted key before put: a failed response may follow a successful write.
      attemptedKeys.push(key);
      const written = await bucket.put(key, files[index], {
        httpMetadata: { contentType: 'application/pdf', cacheControl: 'private, no-store' },
        customMetadata: { expiresAt },
      });
      if (written === null) throw new Error('PDF write was not committed');
    }
    const key = `${prefix}manifest.json`;
    attemptedKeys.push(key);
    const committed = await bucket.put(key, JSON.stringify(manifest), {
      httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' },
      customMetadata: { expiresAt },
    });
    if (committed === null) throw new Error('Manifest write was not committed');
  } catch {
    try {
      await bucket.delete(attemptedKeys);
    } catch {
      // The scheduled cleanup also removes unpublished PDFs using their stored expiry.
      console.error('EVIDENCE_ROLLBACK_FAILED');
    }
    throw new EvidenceStorageError('STORAGE_WRITE_FAILED', 503, '파일 저장에 실패했습니다. 다시 제출해 주세요.');
  }
  return {
    request_id: requestId, evidence_file_ids: metadata.map(file => file.file_id),
    files: metadata, expires_at: expiresAt, access_token: accessToken,
  };
}

export interface EvidenceCleanupResult {
  scanned: number;
  deleted: number;
  skipped: number;
}

function isEvidenceObjectKey(key: string): boolean {
  const parts = key.split('/');
  return parts.length === 3 && parts[0] === 'evidence' && UUID_V4.test(parts[1]) &&
    (parts[2] === 'manifest.json' ||
      (parts[2].endsWith('.pdf') && UUID_V4.test(parts[2].slice(0, -4))));
}

/** Delete only this service's objects, at their immutable upload-time expiry. */
export async function deleteExpiredEvidence(
  bucket: R2Bucket,
  now: Date = new Date(),
): Promise<EvidenceCleanupResult> {
  const cutoff = now.getTime();
  if (!Number.isFinite(cutoff)) {
    throw new EvidenceStorageError('INVALID_CLEANUP_TIME', 503, '정리 기준 시각을 확인해 주세요.');
  }
  const result: EvidenceCleanupResult = { scanned: 0, deleted: 0, skipped: 0 };
  let cursor: string | undefined;
  try {
    do {
      const page = await bucket.list({ prefix: 'evidence/', limit: 1000, cursor, include: ['customMetadata'] });
      const expiredKeys: string[] = [];
      for (const object of page.objects) {
        result.scanned++;
        const expiresAt = object.customMetadata?.expiresAt;
        const expiry = expiresAt === undefined ? Number.NaN : Date.parse(expiresAt);
        // Do not guess a deadline for old/manual/corrupt objects or delete unrelated keys.
        if (!isEvidenceObjectKey(object.key) || !Number.isFinite(expiry) ||
            new Date(expiry).toISOString() !== expiresAt) {
          result.skipped++;
          continue;
        }
        if (expiry <= cutoff) expiredKeys.push(object.key);
      }
      if (expiredKeys.length > 0) {
        await bucket.delete(expiredKeys);
        result.deleted += expiredKeys.length;
      }
      if (!page.truncated) break;
      if (!page.cursor || page.cursor === cursor) throw new Error('Invalid cleanup cursor');
      cursor = page.cursor;
    } while (true);
    return result;
  } catch {
    // Retained objects are retried by the next scheduled scan, including ambiguous deletes.
    throw new EvidenceStorageError('STORAGE_CLEANUP_FAILED', 503, '만료된 증빙파일 정리에 실패했습니다.');
  }
}

function isManifest(value: unknown, requestId: string): value is Manifest {
  if (value === null || typeof value !== 'object') return false;
  const item = value as Partial<Manifest>;
  return item.version === 1 && item.requestId === requestId &&
    typeof item.accessTokenHash === 'string' && TOKEN.test(item.accessTokenHash) &&
    typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt)) &&
    typeof item.expiresAt === 'string' && Number.isFinite(Date.parse(item.expiresAt)) &&
    Date.parse(item.expiresAt) > Date.parse(item.createdAt) &&
    Array.isArray(item.files) && item.files.length >= 1 && item.files.length <= MAX_FILES &&
    item.files.every(file => file !== null && typeof file === 'object' &&
      typeof file.file_id === 'string' && UUID_V4.test(file.file_id) &&
      typeof file.name === 'string' && Number.isInteger(file.size_bytes) &&
      file.size_bytes > 0 && file.size_bytes <= MAX_FILE_BYTES) &&
    new Set(item.files.map(file => file.file_id)).size === item.files.length;
}

/** Reusable B-facing reader. Neither UUIDs nor a user-supplied request_id grant access. */
export async function readEvidenceFile(
  bucket: R2Bucket,
  fileId: string,
  context: EvidenceRequestContext,
  now: Date = new Date(),
): Promise<ArrayBuffer> {
  const requestId = requireUuid(context.requestId);
  fileId = requireUuid(fileId);
  if (!TOKEN.test(context.accessToken)) {
    throw new EvidenceStorageError('ACCESS_DENIED', 403, '이 신청의 파일에 접근할 수 없습니다.');
  }
  try {
    const object = await bucket.get(`evidence/${requestId}/manifest.json`);
    if (object === null) {
      throw new EvidenceStorageError('REQUEST_NOT_FOUND', 404, '신청을 찾을 수 없습니다.');
    }
    if (object.size > 16 * 1024) throw new Error('Invalid manifest size');
    const manifest: unknown = await object.json();
    if (!isManifest(manifest, requestId)) throw new Error('Invalid manifest');
    if (!hashesMatch(await digest(context.accessToken), manifest.accessTokenHash)) {
      throw new EvidenceStorageError('ACCESS_DENIED', 403, '이 신청의 파일에 접근할 수 없습니다.');
    }
    if (now.getTime() >= Date.parse(manifest.expiresAt)) {
      throw new EvidenceStorageError('EVIDENCE_EXPIRED', 410, '증빙파일의 보관 기간이 만료되었습니다.');
    }
    const file = manifest.files.find(candidate => candidate.file_id === fileId);
    if (!file) {
      throw new EvidenceStorageError('FILE_NOT_FOUND', 404, '해당 신청의 파일을 찾을 수 없습니다.');
    }
    const pdf = await bucket.get(`evidence/${requestId}/${fileId}.pdf`);
    if (pdf === null) {
      throw new EvidenceStorageError('FILE_NOT_FOUND', 404, '저장된 파일을 찾을 수 없습니다.');
    }
    if (pdf.size !== file.size_bytes) throw new Error('File size mismatch');
    const bytes = await pdf.arrayBuffer();
    if (bytes.byteLength !== file.size_bytes) throw new Error('File size mismatch');
    return bytes;
  } catch (error) {
    if (error instanceof EvidenceStorageError) throw error;
    throw new EvidenceStorageError('STORAGE_READ_FAILED', 503, '파일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}
