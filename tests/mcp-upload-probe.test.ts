/// <reference types="vite/client" />
import { env } from 'cloudflare:workers';
import { createScheduledController } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { UPLOAD_PROBE_HEADER, UPLOAD_PROBE_PATH } from '../src/mcp/upload-probe';
import fixture from './fixtures/mcp-original-probe.pdf?inline';

const root = (env as unknown as Env).EVIDENCE_BUCKET;
const apiKey = 'synthetic-oob-probe-at-least-32-characters';
const bytes = Uint8Array.from(atob(fixture.split(',')[1]), c => c.charCodeAt(0));
const file = { id: 'synthetic-file', name: 'synthetic.pdf', mimeType: 'application/pdf', size: 1997 };
let prefix: string;
let bindings: Env;
let capturedLogs: unknown[][];

beforeEach(() => {
  prefix = 'oob-tests/' + crypto.randomUUID() + '/';
  const bucket = {
    put: (key: string, value: Parameters<R2Bucket['put']>[1], options?: R2PutOptions) => root.put(prefix + key, value, options),
    get: (key: string) => root.get(prefix + key),
    list: async (options?: R2ListOptions) => {
      const page = await root.list({ ...options, prefix: prefix + (options?.prefix ?? '') });
      return { ...page, objects: page.objects.map(object => ({ ...object, key: object.key.slice(prefix.length) })) };
    },
    delete: (keys: string | string[]) => root.delete(typeof keys === 'string' ? prefix + keys : keys.map(key => prefix + key)),
  } as unknown as R2Bucket;
  bindings = { ...(env as unknown as Env), EVIDENCE_BUCKET: bucket, MCP_API_KEY: apiKey, MCP_FILE_UPLOAD_PROBE: 'true' };
  capturedLogs = [];
  vi.spyOn(console, 'info').mockImplementation((...values) => { capturedLogs.push(values); });
});
afterEach(async () => {
  vi.restoreAllMocks();
  const objects = await root.list({ prefix });
  if (objects.objects.length) await root.delete(objects.objects.map(object => object.key));
});
function rpc(method: string, params: Record<string, unknown> = {}, supported = true, modern = true) {
  return new Request('https://example.test/mcp', {
    method: 'POST', headers: {
      Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': modern ? '2026-07-28' : '2025-11-25',
      ...(modern ? { 'MCP-Method': method, ...(method === 'tools/call' ? { 'MCP-Name': String(params.name) } : {}) } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, ...(modern ? { _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': supported ? { extensions: { 'io.modelcontextprotocol/files': { upload: {} } } } : {},
    } } : {}) } }),
  });
}
async function read(response: Response) {
  const text = await response.text();
  const sse = text.split(/\r?\n/).find(line => line.startsWith('data:'));
  return JSON.parse(sse ? sse.slice(5).trim() : text);
}
async function call(params: Record<string, unknown> = {}, supported = true) {
  return read(await worker.fetch(rpc('tools/call', { name: 'probe_pdf_upload', arguments: { file }, ...params }, supported), bindings));
}
async function issue() {
  const result = (await call()).result;
  expect(result.resultType).toBe('upload_required');
  return result;
}
function upload(issued: { uploads: Array<{ url: string; headers: Record<string, string> }> }, body: Uint8Array = bytes) {
  const target = issued.uploads[0];
  return worker.fetch(new Request(target.url, { method: 'PUT', headers: target.headers, body }), bindings);
}

it('advertises OOB only, exposes the file schema, and keeps echo behavior', async () => {
  const discover = await read(await worker.fetch(rpc('server/discover'), bindings));
  expect(discover.result.capabilities.extensions['io.modelcontextprotocol/files']).toEqual({ upload: {}, maxInlineBytes: 0 });
  const listed = await read(await worker.fetch(rpc('tools/list'), bindings));
  expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo', 'probe_pdf_upload']);
  expect(listed.result.tools[1].inputSchema.properties.file['x-mcp-file']).toEqual({ accept: ['application/pdf'], maxSize: 8192 });
  const echoed = await read(await worker.fetch(rpc('tools/call', { name: 'echo', arguments: { text: '  synthetic\n' } }), bindings));
  expect(echoed.result.structuredContent).toEqual({ text: '  synthetic\n' });
  const invalid = await read(await worker.fetch(rpc('tools/call', { name: 'echo', arguments: {} }), bindings));
  expect(invalid.result.isError).toBe(true);
});

it('returns the required -32021 wire error without issuing a target to unsupported clients', async () => {
  const response = await call({}, false);
  expect(response.error).toMatchObject({ code: -32021, data: { requiredCapabilities: { extensions: { 'io.modelcontextprotocol/files': { upload: {} } } } } });
  expect(response).not.toHaveProperty('result');
  expect((await bindings.EVIDENCE_BUCKET.list()).objects).toHaveLength(0);
});

it('requires a matching PUT receipt before retry success and retains only safe metadata', async () => {
  const issued = await issue();
  expect(issued.uploads[0]).toMatchObject({ fileId: file.id, url: 'https://example.test' + UPLOAD_PROBE_PATH, method: 'PUT', credentials: 'omit' });
  expect(issued.content).toEqual([]);
  expect(issued).not.toHaveProperty('structuredContent');
  expect(issued.uploads[0].headers).not.toHaveProperty('Authorization');
  expect(JSON.stringify(issued)).not.toContain(apiKey);
  expect((await call({ requestState: issued.requestState })).result.structuredContent.outcome).toBe('not_received');
  const uploaded = await upload(issued);
  expect(uploaded.status).toBe(204);
  expect(uploaded.headers.get('Cache-Control')).toContain('no-store');
  const receiptObjects = await bindings.EVIDENCE_BUCKET.list();
  expect(receiptObjects.objects).toHaveLength(1);
  const stored = await bindings.EVIDENCE_BUCKET.get(receiptObjects.objects[0].key);
  const storedText = await stored!.text();
  expect(storedText.length).toBeLessThan(1024);
  for (const excluded of [file.id, file.name, fixture.split(',')[1], issued.requestState, apiKey]) expect(storedText).not.toContain(excluded);
  for (let retry = 0; retry < 2; retry++) {
    const finished = await call({ requestState: issued.requestState });
    expect(finished.result.structuredContent).toEqual({ matched: true, outcome: 'matched', received_bytes: 1997 });
  }
  const logs = JSON.stringify(capturedLogs);
  expect(logs).toContain('upload_received');
  expect(logs).toContain('matched');
  for (const excluded of [file.id, file.name, apiKey, issued.requestState, issued.uploads[0].headers[UPLOAD_PROBE_HEADER]]) expect(logs).not.toContain(excluded);
});

it('rejects changed arguments, wrong tool, forged state and a different principal', async () => {
  const issued = await issue();
  for (const params of [
    { requestState: issued.requestState, arguments: { file: { ...file, name: 'changed.pdf' } } },
    { requestState: issued.requestState, name: 'echo', arguments: { text: 'synthetic' } },
    { requestState: issued.requestState + 'tampered' },
  ]) expect((await call(params)).error.code).toBe(-32602);
  const request = rpc('tools/call', { name: 'probe_pdf_upload', arguments: { file }, requestState: issued.requestState });
  request.headers.set('Authorization', 'Bearer synthetic-different-principal-secret-key');
  const changed = await worker.fetch(request, { ...bindings, MCP_API_KEY: 'synthetic-different-principal-secret-key' });
  expect((await read(changed)).error.code).toBe(-32602);
});

it('rejects token tampering, expiry, foreign origins, invalid bytes and oversized bodies', async () => {
  const issued = await issue();
  const target = issued.uploads[0];
  const modified = new Uint8Array(bytes); modified[50] ^= 1;
  expect((await upload(issued, modified)).status).toBe(422);
  expect((await upload(issued, new Uint8Array(8193))).status).toBe(413);
  const forged = { ...target.headers, [UPLOAD_PROBE_HEADER]: target.headers[UPLOAD_PROBE_HEADER] + 'x' };
  expect((await worker.fetch(new Request(target.url, { method: 'PUT', headers: forged, body: bytes }), bindings)).status).toBe(401);
  expect((await worker.fetch(new Request(target.url, { method: 'PUT', headers: { ...target.headers, Origin: 'https://foreign.example' }, body: bytes }), bindings)).status).toBe(403);
  expect((await bindings.EVIDENCE_BUCKET.list()).objects).toHaveLength(0);
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + 125000);
  expect((await upload(issued)).status).toBe(401);
  expect((await call({ requestState: issued.requestState })).error.code).toBe(-32602);
});

it('cleans up expired receipts even with the probe disabled and preserves unrelated keys', async () => {
  const issued = await issue();
  expect((await upload(issued)).status).toBe(204);
  await bindings.EVIDENCE_BUCKET.put('mcp-upload-probe/unowned.txt', 'preserve');
  await worker.scheduled(createScheduledController({ scheduledTime: Date.now() + 125000, cron: '0 * * * *' }), { ...bindings, MCP_FILE_UPLOAD_PROBE: 'false' });
  expect((await bindings.EVIDENCE_BUCKET.list()).objects.map(object => object.key)).toEqual(['mcp-upload-probe/unowned.txt']);
});

it('does not expose OOB to legacy/disabled clients and retains authentication and body limits', async () => {
  for (const flag of [undefined, 'false', 'TRUE']) {
    const disabled = { ...bindings, MCP_FILE_UPLOAD_PROBE: flag };
    const listed = await read(await worker.fetch(rpc('tools/list'), disabled));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
    expect((await worker.fetch(new Request('https://example.test' + UPLOAD_PROBE_PATH, { method: 'PUT' }), disabled)).status).toBe(404);
  }
  const legacy = await read(await worker.fetch(rpc('tools/list', {}, true, false), bindings));
  expect(legacy.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
  const unauthorized = rpc('tools/list'); unauthorized.headers.delete('Authorization');
  expect((await worker.fetch(unauthorized, bindings)).status).toBe(401);
  expect((await worker.fetch(rpc('tools/call', { name: 'probe_pdf_upload', arguments: { file: { ...file, data: 'a'.repeat(33 * 1024) } } }), bindings)).status).toBe(413);
});

it('rejects inline and nonfixture metadata without generating an upload request', async () => {
  expect((await call({ arguments: { file: { ...file, data: '' } } })).result.structuredContent.outcome).toBe('inline_not_allowed');
  expect((await call({ arguments: { file: { ...file, size: 0 } } })).result.structuredContent.outcome).toBe('invalid_metadata');
});
