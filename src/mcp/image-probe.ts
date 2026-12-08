import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

const MAX_BYTES = 8 * 1024;
const MAX_BASE64 = 4 * Math.ceil(MAX_BYTES / 3);
const DATA_URL_PREFIX = 'data:image/png;base64,';
const EXPECTED_BYTES = 245;
const EXPECTED_SHA256 = '974fb1191eace13354d908280d0c55a4a215297992e54f95b28460390b128aca';
const PNG_SIGNATURE = '\x89PNG\r\n\x1a\n';
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const outcomeSchema = z.enum([
  'matched', 'not_received', 'reference_only', 'invalid_reference', 'ambiguous_input', 'invalid_base64',
  'size_mismatch', 'unsupported_media_type', 'not_png', 'content_mismatch',
]);
type Outcome = z.infer<typeof outcomeSchema>;

// These values may be supplied by a client but never leave this function in logs/results.
const fileSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().max(1024).optional(),
  mimeType: z.string().max(255),
  size: z.number().int().min(0).max(MAX_BYTES),
  data: z.string().max(MAX_BASE64).optional(),
  digest: z.object({
    algorithm: z.literal('sha-256'), value: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  }).strict().optional(),
}).strict().meta({ 'x-mcp-file': { accept: ['image/png'], maxSize: MAX_BYTES } });

function result(outcome: Outcome, receivedBytes = 0) {
  const summary = { matched: outcome === 'matched', outcome, received_bytes: receivedBytes };
  console.info('mcp_image_extension_probe', JSON.stringify({ outcome, received_bytes: receivedBytes }));
  return {
    ...(summary.matched ? {} : { isError: true }),
    content: [{ type: 'text' as const, text: JSON.stringify(summary) }],
    structuredContent: summary,
  };
}

/** Receive one known PNG only. References are observed but never fetched or stored. */
export function registerImageProbe(server: McpServer): void {
  server.registerTool('probe_png_original', {
    title: '합성 PNG 원본 전달 시험',
    description: '지정된 합성 PNG의 원본 전달만 시험합니다. 클라이언트가 제공한 원본 file 또는 image_url만 사용하세요. 모델은 base64, 파일 내용, ID나 주소를 생성·추측·재구성하지 마세요. 실제 원본 전달 정보가 없으면 빈 인자 {}로 호출하세요. HTTPS URL은 내려받지 않으며 주소만 받았다는 결과는 원본 수신 성공이 아닙니다. HTTPS 이외 참조는 거절합니다. file.data와 image_url을 동시에 보내지 마세요. 파일 저장·광고 검토는 하지 않습니다.',
    inputSchema: z.object({
      file: fileSchema.optional(),
      image_url: z.string().min(1).max(MAX_BASE64 + DATA_URL_PREFIX.length).optional(),
    }).strict(),
    outputSchema: z.object({ matched: z.boolean(), outcome: outcomeSchema, received_bytes: z.number().int().nonnegative() }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ file, image_url: imageUrl }) => {
    if (file?.data !== undefined && imageUrl !== undefined) return result('ambiguous_input');
    let encoded = file?.data;
    if (encoded === undefined && imageUrl !== undefined) {
      if (!imageUrl.startsWith('data:')) {
        // Parsing only: a valid HTTPS reference is still not a verified download.
        try {
          return result(new URL(imageUrl).protocol === 'https:' ? 'reference_only' : 'invalid_reference');
        } catch {
          return result('invalid_reference');
        }
      }
      if (!imageUrl.startsWith(DATA_URL_PREFIX)) return result('unsupported_media_type');
      encoded = imageUrl.slice(DATA_URL_PREFIX.length);
    }
    if (encoded === undefined) return result('not_received');
    if (!BASE64.test(encoded)) return result('invalid_base64');
    let decoded: string;
    try {
      decoded = atob(encoded);
      if (btoa(decoded) !== encoded) return result('invalid_base64');
    } catch {
      return result('invalid_base64');
    }
    const size = decoded.length;
    if (size > MAX_BYTES || (file !== undefined && file.size !== size)) return result('size_mismatch', size);
    if (file !== undefined && file.mimeType !== 'image/png') return result('unsupported_media_type', size);
    if (!decoded.startsWith(PNG_SIGNATURE)) return result('not_png', size);
    const bytes = Uint8Array.from(decoded, (char) => char.charCodeAt(0));
    const hashBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = Array.from(hashBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (file?.digest) {
      const digest = btoa(String.fromCharCode(...hashBytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (digest !== file.digest.value) return result('content_mismatch', size);
    }
    return result(size === EXPECTED_BYTES && hash === EXPECTED_SHA256 ? 'matched' : 'content_mismatch', size);
  });
}
