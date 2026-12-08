import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { registerImageProbe } from './image-probe';

export const FILE_PROBE_MAX_BYTES = 8 * 1024;
const EXPECTED_BYTES = 1997;
const EXPECTED_SHA256 = 'e3c73f9623a4e1fa3be2d2f05d21b79beedd5e148f93a32dd1e885eb069fde5f';
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const outcomeSchema = z.enum([
  'matched', 'not_received', 'invalid_base64', 'size_mismatch', 'unsupported_media_type', 'not_pdf', 'content_mismatch',
]);
type Outcome = z.infer<typeof outcomeSchema>;

// All FileInput fields are accepted, but none are echoed or logged.
const fileSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().max(1024).optional(),
  mimeType: z.string().max(255),
  size: z.number().int().min(0).max(FILE_PROBE_MAX_BYTES),
  data: z.string().max(4 * Math.ceil(FILE_PROBE_MAX_BYTES / 3)).optional(),
  digest: z.object({
    algorithm: z.literal('sha-256'), value: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  }).strict().optional(),
}).strict().meta({ 'x-mcp-file': { accept: ['application/pdf'], maxSize: FILE_PROBE_MAX_BYTES } });

function result(outcome: Outcome, receivedBytes: number) {
  const summary = { matched: outcome === 'matched', outcome, received_bytes: receivedBytes };
  console.info('mcp_file_extension_probe', JSON.stringify({ outcome, received_bytes: receivedBytes }));
  return {
    ...(summary.matched ? {} : { isError: true }),
    content: [{ type: 'text' as const, text: JSON.stringify(summary) }],
    structuredContent: summary,
  };
}

/** A single known synthetic fixture only; no storage, external I/O or general file ingestion. */
export function registerFileProbe(server: McpServer): void {
  server.registerTool('probe_pdf_original', {
    title: '합성 PDF 원본 전달 시험',
    description: '지정된 합성 PDF의 원본 바이트 전달만 시험합니다. 첨부 파일은 클라이언트가 채워야 합니다. 모델은 data(base64), 파일 내용이나 파일 참조를 생성·추측·재구성하지 마세요. 원본 data가 없으면 생략하고 미전달 결과를 확인하세요. 일반 사용자 자료는 보내지 마세요. 파일 저장·광고 검토는 하지 않습니다.',
    inputSchema: z.object({ file: fileSchema }).strict(),
    outputSchema: z.object({ matched: z.boolean(), outcome: outcomeSchema, received_bytes: z.number().int().nonnegative() }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ file }) => {
    if (file.data === undefined) return result('not_received', 0);
    if (!BASE64.test(file.data)) return result('invalid_base64', 0);
    let decoded: string;
    try {
      decoded = atob(file.data);
      // Reject noncanonical padding/unused bits as well as invalid characters.
      if (btoa(decoded) !== file.data) return result('invalid_base64', 0);
    } catch {
      return result('invalid_base64', 0);
    }
    const size = decoded.length;
    if (size > FILE_PROBE_MAX_BYTES || file.size !== size) return result('size_mismatch', size);
    if (file.mimeType !== 'application/pdf') return result('unsupported_media_type', size);
    if (!decoded.startsWith('%PDF-')) return result('not_pdf', size);
    const bytes = Uint8Array.from(decoded, (char) => char.charCodeAt(0));
    const hashBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = Array.from(hashBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (file.digest) {
      const digest = btoa(String.fromCharCode(...hashBytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (digest !== file.digest.value) return result('content_mismatch', size);
    }
    return result(size === EXPECTED_BYTES && hash === EXPECTED_SHA256 ? 'matched' : 'content_mismatch', size);
  });
  registerImageProbe(server);
}
