import { createMcpHandler, McpServer, type CallToolResult, type McpServerOptions } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { secretMatches } from '../shared/storage/evidence';
import { MAX_MCP_REQUEST_BYTES, observeMcpRequest } from './diagnostics';
import { FILE_PROBE_MAX_BYTES, registerFileProbe } from './file-probe';
import { createUploadProbe } from './upload-probe';
import { registerAppsProbe } from './apps-probe';

const MAX_TEXT_LENGTH = 2_000;
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

const echoInput = z.object({ text: z.string().min(1).max(MAX_TEXT_LENGTH).regex(/\S/, '공백이 아닌 문구를 입력해 주세요.') }).strict();
function echoResult(args: unknown): CallToolResult {
  const parsed = echoInput.safeParse(args);
  if (!parsed.success) return { isError: true, content: [{ type: 'text', text: 'Invalid echo input' }] };
  return { content: [{ type: 'text', text: parsed.data.text }], structuredContent: parsed.data };
}

function createServer(fileProbe = false, options?: McpServerOptions): McpServer {
  const server = new McpServer({ name: 'cosmetics-ad-review', version: '0.1.0' }, fileProbe ? {
    capabilities: { extensions: { 'io.modelcontextprotocol/files': { maxInlineBytes: FILE_PROBE_MAX_BYTES } } },
  } : options);
  server.registerTool('echo', {
    title: 'MCP 연결 확인',
    description: '연결 테스트용입니다. text를 그대로 반환하며 광고 검토·파일 저장·외부 API 호출을 수행하지 않습니다.',
    inputSchema: echoInput,
    outputSchema: z.object({ text: z.string() }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (args) => echoResult(args));
  if (fileProbe) registerFileProbe(server);
  return server;
}

// The SDK creates a fresh server per exchange, including 2025-era stateless clients.
const handler = createMcpHandler(() => createServer(), { legacy: 'stateless', maxRequestBodySize: MAX_MCP_REQUEST_BYTES });
const fileProbeHandler = createMcpHandler((context) => createServer(context.era === 'modern'), {
  legacy: 'stateless', maxRequestBodySize: MAX_MCP_REQUEST_BYTES,
});

// MCP Apps is backwards compatible with legacy MCP; no 2026-only gate is needed.
const appsProbeHandler = createMcpHandler(() => {
  const server = createServer();
  registerAppsProbe(server);
  return server;
}, { legacy: 'stateless', maxRequestBodySize: MAX_MCP_REQUEST_BYTES });

function rejected(status: number, message: string): Response {
  return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }, {
    status,
    headers: { ...PRIVATE_HEADERS, ...(status === 401 ? { 'WWW-Authenticate': 'Bearer realm="mcp"' } : {}) },
  });
}

export async function handleMcpRequest(request: Request, apiKey?: string, diagnostics = false, fileProbe = false, uploadProbeBucket?: R2Bucket, appsProbe = false): Promise<Response> {
  // Server-to-server clients need no Origin. Browser origins must match this endpoint exactly.
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== new URL(request.url).origin) {
    return rejected(403, '허용되지 않은 Origin입니다.');
  }
  if (!apiKey || apiKey.length < 32 || apiKey.length > 512 || /\s/.test(apiKey)) {
    return rejected(503, 'MCP 인증 설정이 필요합니다.');
  }
  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || token.length > 512 || !await secretMatches(token, apiKey)) {
    return rejected(401, 'MCP 인증 정보를 확인해 주세요.');
  }
  const observation = diagnostics ? await observeMcpRequest(request) : undefined;
  // Keep diagnostic profiles separate: Apps > OOB upload > inline file > echo.
  const selected = appsProbe ? appsProbeHandler : uploadProbeBucket ? createMcpHandler(async (context) => {
    if (context.era !== 'modern') return createServer();
    const probe = await createUploadProbe({ apiKey, bucket: uploadProbeBucket, origin: new URL(request.url).origin });
    const server = createServer(false, probe.serverOptions);
    probe.register(server, echoResult);
    return server;
  }, { legacy: 'stateless', maxRequestBodySize: MAX_MCP_REQUEST_BYTES }) : fileProbe ? fileProbeHandler : handler;
  let response: Response;
  try { response = await selected.fetch(request); }
  finally { if (uploadProbeBucket && !appsProbe) await selected.close(); }
  if (observation) console.info('mcp_client_capability_probe', JSON.stringify({ ...observation, http_status: response.status }));
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(PRIVATE_HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
