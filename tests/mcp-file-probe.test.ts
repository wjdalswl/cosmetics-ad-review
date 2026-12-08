/// <reference types="vite/client" />
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import fixtureUrl from './fixtures/mcp-original-probe.pdf?inline';

const apiKey = 'synthetic-mcp-file-probe-at-least-32-characters';
const bindings: Env = { ...(env as unknown as Env), MCP_API_KEY: apiKey, MCP_FILE_EXTENSION_PROBE: 'true' };
const version = '2026-07-28';
const data = fixtureUrl.split(',')[1];
const privateMarker = 'synthetic-private-metadata-never-echo';
const file = { id: privateMarker, name: privateMarker + '.pdf', mimeType: 'application/pdf', size: 1997, data };

function request(method: string, args?: unknown, modern = true) {
  const protocol = modern ? version : '2025-11-25';
  return new Request('https://example.test/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': protocol,
      ...(modern ? { 'MCP-Method': method, ...(args ? { 'MCP-Name': 'probe_pdf_original' } : {}) } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {
      ...(args ? { name: 'probe_pdf_original', arguments: args } : {}),
      ...(modern ? { _meta: {
        'io.modelcontextprotocol/protocolVersion': version,
        'io.modelcontextprotocol/clientCapabilities': {},
      } } : {}),
    } }),
  });
}

async function json(response: Response) {
  expect(response.status).toBe(200);
  const text = await response.text();
  const dataLine = text.split(/\r?\n/).find((line) => line.startsWith('data:'));
  return JSON.parse(dataLine ? dataLine.slice(5).trim() : text);
}

async function call(input: unknown) {
  return json(await worker.fetch(request('tools/call', { file: input }), bindings));
}

afterEach(() => vi.restoreAllMocks());

describe('synthetic inline MCP file probe', () => {
  it('advertises only inline capacity and preserves the file annotation in tools/list', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const discovered = await json(await worker.fetch(request('server/discover'), {
      ...bindings, MCP_CAPABILITY_DIAGNOSTICS: 'true',
    }));
    expect(discovered.result.capabilities.extensions['io.modelcontextprotocol/files']).toEqual({ maxInlineBytes: 8192 });
    expect(log.mock.calls[0][0]).toBe('mcp_client_capability_probe');
    expect(JSON.parse(log.mock.calls[0][1])).toMatchObject({ phase: 'server/discover', source: 'request_envelope' });
    const listed = await json(await worker.fetch(request('tools/list'), bindings));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo', 'probe_pdf_original', 'probe_png_original']);
    const schema = listed.result.tools[1].inputSchema;
    expect(schema.required).toEqual(['file']);
    expect(schema.properties.file).toMatchObject({
      type: 'object', required: ['id', 'mimeType', 'size'],
      'x-mcp-file': { accept: ['application/pdf'], maxSize: 8192 },
    });
    expect(schema.properties.file.properties.data.type).toBe('string');
  });

  it('matches the known original bytes without reflecting file data or metadata', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const output = await call(file);
    expect(output.result).not.toHaveProperty('isError');
    expect(output.result.structuredContent).toEqual({ matched: true, outcome: 'matched', received_bytes: 1997 });
    expect(log.mock.calls).toEqual([['mcp_file_extension_probe', '{"outcome":"matched","received_bytes":1997}']]);
    const returned = JSON.stringify(output);
    for (const sensitive of [privateMarker, data, apiKey]) {
      expect(returned).not.toContain(sensitive);
      expect(JSON.stringify(log.mock.calls)).not.toContain(sensitive);
    }
  });

  it('rejects a changed byte even when PDF magic and declared size remain valid', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const original = atob(data);
    const changed = original.slice(0, 50) + String.fromCharCode(original.charCodeAt(50) ^ 1) + original.slice(51);
    expect((await call({ ...file, data: btoa(changed) })).result.structuredContent)
      .toEqual({ matched: false, outcome: 'content_mismatch', received_bytes: 1997 });
  });

  it('reports missing inline bytes without requesting an out-of-band upload', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { data: _data, ...metadata } = file;
    const output = await call(metadata);
    expect(output.result).toMatchObject({ isError: true, structuredContent: { matched: false, outcome: 'not_received', received_bytes: 0 } });
    expect(output.result).not.toHaveProperty('uploads');
    expect(output.result).not.toHaveProperty('requestState');
  });

  it('enforces the decoded byte limit when 8193 bytes claim to be 8192', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const encoded = btoa('%PDF-' + 'x'.repeat(8193 - 5));
    expect(encoded.length).toBe(4 * Math.ceil(8192 / 3));
    expect((await call({ ...file, size: 8192, data: encoded })).result.structuredContent)
      .toEqual({ matched: false, outcome: 'size_mismatch', received_bytes: 8193 });
  });

  it.each(['not base64!', 'AB==', 'JVBERi0=\n'])('rejects malformed or noncanonical base64', async (encoded) => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect((await call({ ...file, data: encoded })).result.structuredContent)
      .toEqual({ matched: false, outcome: 'invalid_base64', received_bytes: 0 });
  });

  it.each([
    [{ ...file, size: 1996 }, 'size_mismatch', 1997],
    [{ ...file, mimeType: 'text/plain' }, 'unsupported_media_type', 1997],
    [{ ...file, size: 5, data: btoa('hello') }, 'not_pdf', 5],
    [{ ...file, digest: { algorithm: 'sha-256', value: 'a'.repeat(43) } }, 'content_mismatch', 1997],
  ])('checks declared size, MIME, PDF magic and any supplied digest', async (input, outcome, bytes) => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect((await call(input)).result.structuredContent)
      .toEqual({ matched: false, outcome, received_bytes: bytes });
  });

  it.each([undefined, 'false', 'TRUE'])('exposes only echo and no file extension when flag is %s', async (flag) => {
    const disabled = { ...bindings, MCP_FILE_EXTENSION_PROBE: flag };
    const discovered = await json(await worker.fetch(request('server/discover'), disabled));
    expect(discovered.result.capabilities.extensions?.['io.modelcontextprotocol/files']).toBeUndefined();
    const listed = await json(await worker.fetch(request('tools/list'), disabled));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
    const rejected = await json(await worker.fetch(request('tools/call', { file }), disabled));
    expect(rejected.error).toBeDefined();
  });

  it('does not expose the extension tool to legacy clients even while enabled', async () => {
    const listed = await json(await worker.fetch(request('tools/list', undefined, false), bindings));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
  });

  it('preserves authentication and the 32KiB request limit with the probe enabled', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const unauthorized = request('tools/call', { file });
    unauthorized.headers.set('Authorization', 'Bearer invalid');
    expect((await worker.fetch(unauthorized, bindings)).status).toBe(401);
    const large = request('tools/call', { file: { ...file, data: 'a'.repeat(33 * 1024) } });
    expect((await worker.fetch(large, bindings)).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });
});
