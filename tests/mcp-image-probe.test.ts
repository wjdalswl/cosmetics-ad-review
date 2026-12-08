/// <reference types="vite/client" />
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import fixtureUrl from './fixtures/mcp-original-probe.png?inline';

const apiKey = 'synthetic-mcp-image-probe-at-least-32-characters';
const bindings: Env = { ...(env as unknown as Env), MCP_API_KEY: apiKey, MCP_FILE_EXTENSION_PROBE: 'true' };
const data = fixtureUrl.split(',')[1];
const marker = 'synthetic-private-image-metadata';
const file = { id: marker, name: marker + '.png', mimeType: 'image/png', size: 245, data };
const dataUrl = 'data:image/png;base64,' + data;

function rpc(method: string, args?: Record<string, unknown>, modern = true) {
  const version = modern ? '2026-07-28' : '2025-11-25';
  return new Request('https://example.test/mcp', {
    method: 'POST', headers: {
      Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': version,
      ...(modern ? { 'MCP-Method': method, ...(args ? { 'MCP-Name': 'probe_png_original' } : {}) } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {
      ...(args ? { name: 'probe_png_original', arguments: args } : {}),
      ...(modern ? { _meta: {
        'io.modelcontextprotocol/protocolVersion': version,
        'io.modelcontextprotocol/clientCapabilities': {},
      } } : {}),
    } }),
  });
}
async function read(response: Response) {
  expect(response.status).toBe(200);
  const text = await response.text();
  const sse = text.split(/\r?\n/).find(line => line.startsWith('data:'));
  return JSON.parse(sse ? sse.slice(5).trim() : text);
}
async function call(args: Record<string, unknown>) {
  return read(await worker.fetch(rpc('tools/call', args), bindings));
}
afterEach(() => vi.restoreAllMocks());

describe('synthetic PNG original transfer probe', () => {
  it('offers an optional annotated PNG field alongside the unchanged PDF tool', async () => {
    const listed = await read(await worker.fetch(rpc('tools/list'), bindings));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo', 'probe_pdf_original', 'probe_png_original']);
    const schema = listed.result.tools[2].inputSchema;
    expect(schema.required ?? []).toEqual([]);
    expect(schema.properties.file).toMatchObject({
      type: 'object', required: ['id', 'mimeType', 'size'],
      'x-mcp-file': { accept: ['image/png'], maxSize: 8192 },
    });
    expect(schema.properties.image_url.type).toBe('string');
  });

  it.each([{ file }, { image_url: dataUrl }])('matches only the fixed PNG through either byte input without leaking it', async args => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const output = await call(args);
    expect(output.result).not.toHaveProperty('isError');
    expect(output.result.structuredContent).toEqual({ matched: true, outcome: 'matched', received_bytes: 245 });
    expect(log.mock.calls).toEqual([['mcp_image_extension_probe', '{"outcome":"matched","received_bytes":245}']]);
    const serialized = JSON.stringify([output, log.mock.calls]);
    for (const secret of [marker, data, apiKey]) expect(serialized).not.toContain(secret);
  });

  it('distinguishes a transformed PNG from the byte-for-byte original despite the same type and size', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bytes = atob(data);
    const changed = bytes.slice(0, 64) + String.fromCharCode(bytes.charCodeAt(64) ^ 1) + bytes.slice(65);
    const output = await call({ file: { ...file, data: btoa(changed) } });
    expect(output.result).toMatchObject({ isError: true, structuredContent: { matched: false, outcome: 'content_mismatch', received_bytes: 245 } });
  });

  it.each([{}, { file: { id: marker, mimeType: 'image/png', size: 245 } }])('reports missing bytes instead of requiring invented attachment metadata', async args => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect((await call(args)).result.structuredContent).toEqual({ matched: false, outcome: 'not_received', received_bytes: 0 });
  });

  it('observes a claimed HTTPS reference without fetching or reflecting it', async () => {
    const imageUrl = 'https://untrusted.example/image.png?token=' + marker;
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('must not fetch a reference'));
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const output = await call({ image_url: imageUrl });
    expect(output.result).toMatchObject({ isError: true, structuredContent: { matched: false, outcome: 'reference_only', received_bytes: 0 } });
    expect(fetch).not.toHaveBeenCalled();
    const serialized = JSON.stringify([output, log.mock.calls]);
    expect(serialized).not.toContain(imageUrl);
    expect(serialized).not.toContain(marker);
  });

  it.each(['not a URL', 'blob:https://example.test/' + marker, 'input/' + marker, 'file:///tmp/' + marker, 'http://untrusted.example/' + marker])('does not misreport an unsupported reference as an HTTPS URL', async imageUrl => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('must not fetch a reference'));
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const output = await call({ image_url: imageUrl });
    expect(output.result.structuredContent).toEqual({ matched: false, outcome: 'invalid_reference', received_bytes: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify([output, log.mock.calls])).not.toContain(imageUrl);
  });

  it('rejects multiple byte/reference sources instead of silently accepting one', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    for (const imageUrl of [dataUrl, 'https://untrusted.example/' + marker]) {
      expect((await call({ file, image_url: imageUrl })).result.structuredContent)
        .toEqual({ matched: false, outcome: 'ambiguous_input', received_bytes: 0 });
    }
  });

  it.each(['not base64!', 'AB==', data + '\n'])('rejects malformed or noncanonical byte encoding', async encoded => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect((await call({ image_url: 'data:image/png;base64,' + encoded })).result.structuredContent)
      .toEqual({ matched: false, outcome: 'invalid_base64', received_bytes: 0 });
  });

  it.each([
    [{ file: { ...file, size: 244 } }, 'size_mismatch', 245],
    [{ file: { ...file, mimeType: 'image/jpeg' } }, 'unsupported_media_type', 245],
    [{ image_url: 'data:image/jpeg;base64,' + data }, 'unsupported_media_type', 0],
    [{ file: { ...file, size: 5, data: btoa('hello') } }, 'not_png', 5],
    [{ file: { ...file, digest: { algorithm: 'sha-256', value: 'a'.repeat(43) } } }, 'content_mismatch', 245],
  ] as const)('checks declared size, MIME, PNG signature and client digest', async (args, outcome, bytes) => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect((await call(args)).result.structuredContent).toEqual({ matched: false, outcome, received_bytes: bytes });
  });

  it('enforces the decoded 8KiB limit on data URLs even when base64 has the same length', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const large = btoa('\x89PNG\r\n\x1a\n' + 'x'.repeat(8193 - 8));
    expect(large.length).toBe(4 * Math.ceil(8192 / 3));
    expect((await call({ image_url: 'data:image/png;base64,' + large })).result.structuredContent)
      .toEqual({ matched: false, outcome: 'size_mismatch', received_bytes: 8193 });
  });

  it('keeps the tool unavailable when the flag is off or the protocol is legacy', async () => {
    for (const [config, modern] of [[{ ...bindings, MCP_FILE_EXTENSION_PROBE: 'false' }, true], [bindings, false]] as const) {
      const listed = await read(await worker.fetch(rpc('tools/list', undefined, modern), config));
      expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
      const output = await read(await worker.fetch(rpc('tools/call', { file }, modern), config));
      expect(output.error).toBeDefined();
    }
  });

  it('keeps auth, foreign Origin and 32KiB checks ahead of image processing', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const unauthorized = rpc('tools/call', { file }); unauthorized.headers.delete('Authorization');
    expect((await worker.fetch(unauthorized, bindings)).status).toBe(401);
    const foreign = rpc('tools/call', { file }); foreign.headers.set('Origin', 'https://foreign.example');
    expect((await worker.fetch(foreign, bindings)).status).toBe(403);
    expect((await worker.fetch(rpc('tools/call', { image_url: 'a'.repeat(33 * 1024) }), bindings)).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });
});
