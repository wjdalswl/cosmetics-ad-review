import { handleMcpRequest } from './mcp/server';
import { deleteExpiredUploadProbeReceipts, handleUploadProbe, UPLOAD_PROBE_PATH } from './mcp/upload-probe';
import {
  deleteExpiredEvidence, EvidenceStorageError, readEvidenceFile, requireUuid, retentionDays, secretMatches, uploadEvidenceFiles,
} from './shared/storage/evidence';

export interface Env {
  EVIDENCE_BUCKET: R2Bucket;
  UPLOAD_API_KEY?: string;
  MCP_API_KEY?: string;
  MCP_CAPABILITY_DIAGNOSTICS?: string;
  MCP_FILE_EXTENSION_PROBE?: string;
  MCP_FILE_UPLOAD_PROBE?: string;
  MCP_APPS_UI_PROBE?: string;
  EVIDENCE_RETENTION_DAYS?: string;
}

// Bound multipart parsing as well as the individual files; do not trust Content-Length alone.
const MAX_REQUEST_BYTES = 42 * 1024 * 1024;
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

function json(value: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(value, { status, headers: { ...PRIVATE_HEADERS, ...headers } });
}

function bearer(request: Request): string {
  const header = request.headers.get('Authorization');
  const match = header?.match(/^Bearer ([^\s]+)$/i);
  if (!match) throw new EvidenceStorageError('UNAUTHORIZED', 401, '인증 정보가 필요합니다.');
  return match[1];
}

async function uploadedFiles(request: Request): Promise<File[]> {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!/^multipart\/form-data\s*;/i.test(contentType)) {
    throw new EvidenceStorageError('INVALID_CONTENT_TYPE', 415, 'multipart/form-data로 PDF를 제출해 주세요.');
  }
  if (Number(request.headers.get('Content-Length')) > MAX_REQUEST_BYTES) {
    throw new EvidenceStorageError('REQUEST_TOO_LARGE', 413, '전체 업로드 크기를 초과했습니다.');
  }
  if (!request.body) throw new EvidenceStorageError('INVALID_MULTIPART', 400, '업로드할 파일이 없습니다.');
  let consumed = 0;
  let exceeded = false;
  const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      consumed += chunk.byteLength;
      if (consumed > MAX_REQUEST_BYTES) {
        exceeded = true;
        throw new Error('Upload body too large');
      }
      controller.enqueue(chunk);
    },
  }));
  let form: FormData;
  try {
    form = await new Response(limited, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    if (exceeded) throw new EvidenceStorageError('REQUEST_TOO_LARGE', 413, '전체 업로드 크기를 초과했습니다.');
    throw new EvidenceStorageError('INVALID_MULTIPART', 400, '파일 업로드 형식을 확인해 주세요.');
  }
  const files: File[] = [];
  for (const [key, value] of form) {
    if (key !== 'files' || !(value instanceof File)) {
      throw new EvidenceStorageError('INVALID_MULTIPART', 400, 'files 항목에 PDF 파일을 첨부해 주세요.');
    }
    files.push(value);
  }
  return files;
}

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    try {
      const result = await deleteExpiredEvidence(env.EVIDENCE_BUCKET, new Date(controller.scheduledTime));
      await deleteExpiredUploadProbeReceipts(env.EVIDENCE_BUCKET, new Date(controller.scheduledTime));
      if (result.skipped > 0) console.warn('EVIDENCE_CLEANUP_SKIPPED', result.skipped);
    } catch {
      // Keep source text, IDs, tokens and raw storage errors out of logs.
      console.error('EVIDENCE_CLEANUP_FAILED');
      throw new Error('EVIDENCE_CLEANUP_FAILED');
    }
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      if (path === '/mcp') return await handleMcpRequest(request, env.MCP_API_KEY,
        env.MCP_CAPABILITY_DIAGNOSTICS === 'true', env.MCP_FILE_EXTENSION_PROBE === 'true',
        env.MCP_FILE_UPLOAD_PROBE === 'true' ? env.EVIDENCE_BUCKET : undefined, env.MCP_APPS_UI_PROBE === 'true');
      if (path === UPLOAD_PROBE_PATH && env.MCP_FILE_UPLOAD_PROBE === 'true' && env.MCP_APPS_UI_PROBE !== 'true') {
        if (!env.MCP_API_KEY || env.MCP_API_KEY.length < 32 || env.MCP_API_KEY.length > 512 || /\s/.test(env.MCP_API_KEY)) {
          return json({ error: { code: 'INVALID_CONFIGURATION' } }, 503);
        }
        return await handleUploadProbe(request, { apiKey: env.MCP_API_KEY, bucket: env.EVIDENCE_BUCKET, origin: new URL(request.url).origin });
      }
      if (path === '/api/evidence') {
        if (request.method !== 'POST') return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'POST 요청을 사용해 주세요.' } }, 405, { Allow: 'POST' });
        if (!env.UPLOAD_API_KEY || env.UPLOAD_API_KEY.length < 32) {
          throw new EvidenceStorageError('INVALID_CONFIGURATION', 503, '업로드 인증 설정이 필요합니다.');
        }
        const token = bearer(request);
        if (token.length > 512 || !await secretMatches(token, env.UPLOAD_API_KEY)) {
          throw new EvidenceStorageError('UNAUTHORIZED', 401, '인증 정보를 확인해 주세요.');
        }
        const days = retentionDays(env.EVIDENCE_RETENTION_DAYS);
        const result = await uploadEvidenceFiles(env.EVIDENCE_BUCKET, await uploadedFiles(request), { retentionDays: days });
        return json(result, 201);
      }
      const match = path.match(/^\/api\/evidence\/([^/]+)\/([^/]+)$/);
      if (match) {
        if (request.method !== 'GET') return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'GET 요청을 사용해 주세요.' } }, 405, { Allow: 'GET' });
        const token = bearer(request);
        const requestId = requireUuid(match[1]);
        const fileId = requireUuid(match[2]);
        const bytes = await readEvidenceFile(env.EVIDENCE_BUCKET, fileId, { requestId, accessToken: token });
        return new Response(bytes, {
          headers: { ...PRIVATE_HEADERS, 'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="${fileId}.pdf"` },
        });
      }
      return json({ error: { code: 'NOT_FOUND', message: '요청 경로를 찾을 수 없습니다.' } }, 404);
    } catch (error) {
      if (error instanceof EvidenceStorageError) {
        return json({ error: { code: error.code, message: error.message } }, error.status,
          error.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {});
      }
      return json({ error: { code: 'INTERNAL_ERROR', message: '요청을 처리하지 못했습니다.' } }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
