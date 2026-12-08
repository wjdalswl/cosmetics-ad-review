import {
  CLIENT_CAPABILITIES_META_KEY, createRequestStateCodec, MissingRequiredClientCapabilityError,
  ProtocolError, ProtocolErrorCode, type CallToolResult, type McpServer, type McpServerOptions,
} from '@modelcontextprotocol/server';
import { z } from 'zod';

export const UPLOAD_PROBE_PATH = '/mcp/file-upload-probe';
export const UPLOAD_PROBE_HEADER = 'X-Mcp-Upload-Probe-Token';
const TOOL = 'probe_pdf_upload';
const EXTENSION = 'io.modelcontextprotocol/files';
const PREFIX = 'mcp-upload-probe/';
const LIMIT = 8192;
const TTL = 120;
const FIXTURE_SIZE = 1997;
const FIXTURE_HASH = 'e3c73f9623a4e1fa3be2d2f05d21b79beedd5e148f93a32dd1e885eb069fde5f';
const PRIVATE = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const HEX = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const inputSchema = z.object({ file: z.object({
  id: z.string().min(1).max(128), name: z.string().max(1024).optional(),
  mimeType: z.string().max(255), size: z.number().int().min(0).max(LIMIT),
  data: z.string().max(4 * Math.ceil(LIMIT / 3)).optional(),
  digest: z.object({ algorithm: z.literal('sha-256'), value: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict().optional(),
}).strict().meta({ 'x-mcp-file': { accept: ['application/pdf'], maxSize: LIMIT } }) }).strict();
const stateSchema = z.object({
  nonce: z.string().regex(UUID), argsHash: z.string().regex(HEX), expires: z.number().int(),
  tool: z.literal(TOOL), target: z.literal(UPLOAD_PROBE_PATH), issuedUpload: z.literal(true),
}).strict();
type State = z.infer<typeof stateSchema>;
const receiptSchema = stateSchema.extend({
  matched: z.literal(true), received_bytes: z.literal(FIXTURE_SIZE), sha256: z.literal(FIXTURE_HASH),
});
export interface UploadProbeConfig { apiKey: string; bucket: R2Bucket; origin: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function log(outcome: string, bytes = 0) {
  console.info('mcp_file_upload_probe', JSON.stringify({ outcome, received_bytes: bytes }));
}
function result(outcome: string, bytes = 0): CallToolResult {
  log(outcome, bytes);
  const summary = { matched: outcome === 'matched', outcome, received_bytes: bytes };
  return { ...(summary.matched ? {} : { isError: true }), content: [{ type: 'text', text: JSON.stringify(summary) }], structuredContent: summary };
}
function response(status: number, outcome: string) {
  return Response.json({ outcome }, { status, headers: PRIVATE });
}
function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}
async function material(config: UploadProbeConfig, purpose: string) {
  const root = await crypto.subtle.importKey('raw', new TextEncoder().encode(config.apiKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', root, new TextEncoder().encode('mcp-upload-probe-v1|' + purpose + '|' + config.origin)));
}
async function uploadKey(config: UploadProbeConfig) {
  return crypto.subtle.importKey('raw', await material(config, 'upload'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function tokenBody(state: State) { return [state.nonce, state.expires, state.argsHash].join('.'); }
async function mintToken(config: UploadProbeConfig, state: State) {
  const body = tokenBody(state);
  return body + '.' + encode(new Uint8Array(await crypto.subtle.sign('HMAC', await uploadKey(config), new TextEncoder().encode(body))));
}
async function verifyToken(config: UploadProbeConfig, token: string): Promise<State | undefined> {
  const parts = token.split('.');
  if (parts.length !== 4 || !UUID.test(parts[0]) || !/^\d{10}$/.test(parts[1]) || !HEX.test(parts[2]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[3])) return;
  const expires = Number(parts[1]);
  if (expires <= Math.floor(Date.now() / 1000)) return;
  const signature = Uint8Array.from(atob(parts[3].replace(/-/g, '+').replace(/_/g, '/') + '='), c => c.charCodeAt(0));
  if (!await crypto.subtle.verify('HMAC', await uploadKey(config), signature, new TextEncoder().encode(parts.slice(0, 3).join('.')))) return;
  return { nonce: parts[0], expires, argsHash: parts[2], tool: TOOL, target: UPLOAD_PROBE_PATH, issuedUpload: true };
}
function requireUploadCapability(envelope: unknown): void {
  const caps = isRecord(envelope) ? envelope[CLIENT_CAPABILITIES_META_KEY] : undefined;
  const extensions = isRecord(caps) ? caps.extensions : undefined;
  const files = isRecord(extensions) ? extensions[EXTENSION] : undefined;
  if (!isRecord(files) || !isRecord(files.upload)) {
    log('not_supported');
    throw new MissingRequiredClientCapabilityError({ requiredCapabilities: { extensions: { [EXTENSION]: { upload: {} } } } });
  }
}
function receiptKey(nonce: string) { return PREFIX + nonce + '.json'; }
function invalidState(): never {
  log('invalid_state');
  throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Invalid or expired requestState');
}

/** Public SDK handlers preserve extension results and required JSON-RPC errors. */
export async function createUploadProbe(config: UploadProbeConfig) {
  const codec = createRequestStateCodec<State>({
    key: await material(config, 'state'), ttlSeconds: TTL,
    bind: ctx => ctx.mcpReq.method + '|' + config.origin + '|' + TOOL,
  });
  const serverOptions: McpServerOptions = {
    capabilities: { extensions: { [EXTENSION]: { upload: {}, maxInlineBytes: 0 } } },
    requestState: { verify: codec.verify },
  };
  return {
    serverOptions,
    register(server: McpServer, echo: (args: unknown) => CallToolResult) {
      server.registerTool(TOOL, {
        title: '합성 PDF 별도 업로드 시험',
        description: '지정 합성 PDF의 별도 원본 업로드 시험입니다. 클라이언트만 첨부 원본을 연결해야 합니다. 모델은 파일 데이터·참조·업로드 주소를 생성하거나 추측하지 마세요. 일반 사용자 자료는 보내지 마세요. 원본을 저장하거나 광고를 검토하지 않습니다.',
        inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      }, async () => result('invalid_metadata'));
      // registerTool converts exceptions into tool errors; this public handler retains
      // the draft's -32021 and -32602 wire requirements while sharing the echo handler.
      server.server.setRequestHandler('tools/call', async (request, ctx) => {
        const stateValue = ctx.mcpReq.requestState();
        if (request.params.name !== TOOL) {
          if (stateValue !== undefined) invalidState();
          if (request.params.name === 'echo') return echo(request.params.arguments);
          throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown tool');
        }
        const parsed = inputSchema.safeParse(request.params.arguments);
        if (!parsed.success) {
          if (stateValue !== undefined) invalidState();
          return result('invalid_metadata');
        }
        const { file } = parsed.data;
        // Zod emits object fields in schema order: equivalent key order/number spelling
        // have the same hash, while every accepted argument (including metadata) is bound.
        const argsHash = await sha(JSON.stringify(parsed.data));
        if (stateValue !== undefined) {
          const state = stateSchema.safeParse(stateValue);
          if (!state.success || state.data.argsHash !== argsHash || state.data.expires <= Math.floor(Date.now() / 1000)) invalidState();
          requireUploadCapability(ctx.mcpReq.envelope);
          try {
            const object = await config.bucket.get(receiptKey(state.data.nonce));
            if (!object || object.size > 1024) return result('not_received');
            const receipt = receiptSchema.safeParse(await object.json());
            if (!receipt.success || tokenBody(receipt.data) !== tokenBody(state.data)) return result('not_received');
            return result('matched', FIXTURE_SIZE);
          } catch { return result('not_received'); }
        }
        if (file.data !== undefined) return result('inline_not_allowed');
        if (file.size !== FIXTURE_SIZE || file.mimeType !== 'application/pdf') return result('invalid_metadata');
        const expectedDigest = encode(Uint8Array.from(FIXTURE_HASH.match(/../g)!, h => Number.parseInt(h, 16)));
        if (file.digest && file.digest.value !== expectedDigest) return result('invalid_metadata');
        requireUploadCapability(ctx.mcpReq.envelope);
        const state: State = { nonce: crypto.randomUUID(), expires: Math.floor(Date.now() / 1000) + TTL, argsHash, tool: TOOL, target: UPLOAD_PROBE_PATH, issuedUpload: true };
        const token = await mintToken(config, state);
        log('upload_requested');
        return {
          resultType: 'upload_required', content: [],
          uploads: [{ fileId: file.id, url: config.origin + UPLOAD_PROBE_PATH, method: 'PUT',
            headers: { 'Content-Type': 'application/pdf', [UPLOAD_PROBE_HEADER]: token },
            credentials: 'omit', expiresAt: new Date(state.expires * 1000).toISOString() }],
          requestState: await codec.mint(state, ctx),
        };
      });
    },
  };
}

/** The destination verifies bytes, discards them, and retains only an expiring receipt. */
export async function handleUploadProbe(request: Request, config: UploadProbeConfig): Promise<Response> {
  if (request.headers.has('Origin') && request.headers.get('Origin') !== config.origin) return response(403, 'forbidden');
  if (request.method !== 'PUT') return response(405, 'method_not_allowed');
  const token = request.headers.get(UPLOAD_PROBE_HEADER);
  if (!token || token.length > 512) return response(401, 'invalid_token');
  const state = await verifyToken(config, token);
  if (!state) return response(401, 'invalid_token');
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/pdf') return response(415, 'invalid_upload');
  if (Number(request.headers.get('Content-Length')) > LIMIT) return response(413, 'invalid_upload');
  if (!request.body) return response(400, 'invalid_upload');
  const reader = request.body.getReader();
  const bytes = new Uint8Array(LIMIT);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.byteLength > LIMIT) {
        void reader.cancel().catch(() => undefined);
        return response(413, 'invalid_upload');
      }
      bytes.set(value, length); length += value.byteLength;
    }
  } catch { return response(400, 'invalid_upload'); }
  finally { reader.releaseLock(); }
  const original = bytes.subarray(0, length);
  if (length !== FIXTURE_SIZE || new TextDecoder().decode(original.subarray(0, 5)) !== '%PDF-' || await sha(original) !== FIXTURE_HASH) {
    log('invalid_upload', length);
    return response(422, 'invalid_upload');
  }
  // Recheck expiry after the body transfer. A slow sender cannot extend its ticket.
  if (state.expires <= Math.floor(Date.now() / 1000)) return response(401, 'invalid_token');
  const receipt = { ...state, matched: true, received_bytes: FIXTURE_SIZE, sha256: FIXTURE_HASH };
  try {
    await config.bucket.put(receiptKey(state.nonce), JSON.stringify(receipt), {
      httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' },
      customMetadata: { expiresAt: new Date(state.expires * 1000).toISOString() },
    });
  } catch { return response(503, 'receipt_unavailable'); }
  log('upload_received', FIXTURE_SIZE);
  return new Response(null, { status: 204, headers: PRIVATE });
}

/** Runs even while the probe is disabled, so abandoned receipts are still removed. */
export async function deleteExpiredUploadProbeReceipts(bucket: R2Bucket, now = new Date()): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor, include: ['customMetadata'], limit: 1000 });
    const keys = page.objects.filter(object => {
      const nonce = object.key.slice(PREFIX.length, -5);
      const expiry = object.customMetadata?.expiresAt;
      return object.key === receiptKey(nonce) && UUID.test(nonce) && expiry !== undefined &&
        Number.isFinite(Date.parse(expiry)) && new Date(Date.parse(expiry)).toISOString() === expiry && Date.parse(expiry) <= now.getTime();
    }).map(object => object.key);
    if (keys.length) await bucket.delete(keys);
    if (!page.truncated) return;
    if (!page.cursor || page.cursor === cursor) throw new Error('PROBE_CLEANUP_FAILED');
    cursor = page.cursor;
  } while (true);
}
