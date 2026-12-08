import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';

const apiKey = 'synthetic-mcp-key-at-least-32-characters';
const bindings: Env = { ...(env as unknown as Env), MCP_API_KEY: apiKey, MCP_CAPABILITY_DIAGNOSTICS: 'true' };
const legacy = '2025-11-25';
const modern = '2026-07-28';
const marker = 'synthetic-private-value-do-not-log';

function rpc(method: string, params: Record<string, unknown> = {}, protocol = legacy) {
  return new Request('https://example.test/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': protocol,
      ...(protocol === modern ? { 'MCP-Method': method, 'MCP-Name': 'echo' } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: marker, method, params }),
  });
}

function capture() {
  const spy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  return {
    spy,
    observation() {
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toBe('mcp_client_capability_probe');
      return JSON.parse(spy.mock.calls[0][1]);
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('opt-in MCP capability diagnostics', () => {
  it('observes initialize capabilities without leaking request values or arbitrary names', async () => {
    const log = capture();
    const response = await worker.fetch(rpc('initialize', {
      protocolVersion: legacy,
      capabilities: {
        extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app', marker] }, [marker]: {} },
        elicitation: {}, roots: {},
      },
      clientInfo: { name: marker, version: marker },
      _meta: { file_url: `https://example.test/${marker}`, [marker]: marker },
    }), bindings);
    expect(response.status).toBe(200);
    await response.text();
    expect(log.observation()).toEqual({
      phase: 'initialize', source: 'initialize', protocol: legacy,
      ui_declared: true, ui_html_declared: true,
      files_declared: false, files_upload_declared: false, files_download_declared: false,
      elicitation_form_declared: true, elicitation_url_declared: false, roots_declared: true,
      metadata_file_fields_present: true, argument_file_fields_present: false, http_status: 200,
    });
    const serialized = JSON.stringify(log.spy.mock.calls);
    expect(serialized).not.toContain(marker);
    expect(serialized).not.toContain(apiKey);
    expect(serialized).not.toContain('https://');
  });

  it('observes modern per-request files and UI declarations while echo remains unchanged', async () => {
    const log = capture();
    const response = await worker.fetch(rpc('tools/call', {
      name: 'echo', arguments: { text: marker },
      _meta: {
        'io.modelcontextprotocol/protocolVersion': modern,
        'io.modelcontextprotocol/clientCapabilities': {
          extensions: {
            'io.modelcontextprotocol/files': { upload: {}, download: {} },
            'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] },
          },
          elicitation: { url: {} },
        },
      },
    }, modern), bindings);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { structuredContent: { text: marker } } });
    expect(log.observation()).toMatchObject({
      phase: 'tools/call', source: 'request_envelope', protocol: modern,
      files_declared: true, files_upload_declared: true, files_download_declared: true,
      ui_html_declared: true, elicitation_form_declared: false, elicitation_url_declared: true,
    });
    expect(JSON.stringify(log.spy.mock.calls)).not.toContain(marker);
  });

  it.each(['image', 'images', 'image_url', 'data', 'url'])('observes candidate %s fields without logging their names or values', async field => {
    const log = capture();
    const response = await worker.fetch(rpc('tools/call', {
      name: 'echo', arguments: { text: 'hello', [field]: marker },
      _meta: {
        'io.modelcontextprotocol/protocolVersion': modern,
        'io.modelcontextprotocol/clientCapabilities': {},
        [field]: marker,
      },
    }, modern), bindings);
    expect(response.status).toBe(200);
    await response.text();
    expect(log.observation()).toMatchObject({ metadata_file_fields_present: true, argument_file_fields_present: true });
    expect(JSON.stringify(log.spy.mock.calls)).not.toContain(marker);
    expect(Object.keys(log.observation())).not.toContain(field);
  });

  it('does not mistake a legacy stateless tool call for an unsupported client', async () => {
    const log = capture();
    const response = await worker.fetch(rpc('tools/call', { name: 'echo', arguments: { text: marker } }), bindings);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    expect(await response.text()).toContain(marker);
    expect(log.observation()).toMatchObject({ source: 'absent_on_request', protocol: 'absent' });
    expect(JSON.stringify(log.spy.mock.calls)).not.toContain(marker);
  });

  it.each([undefined, 'false', 'TRUE'])('keeps diagnostics off for flag %s', async (flag) => {
    const log = capture();
    const response = await worker.fetch(rpc('tools/call', { name: 'echo', arguments: { text: marker } }), {
      ...bindings, MCP_CAPABILITY_DIAGNOSTICS: flag,
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(marker);
    expect(log.spy).not.toHaveBeenCalled();
  });

  it.each(['unauthorized', 'origin', 'configuration'])('does not log rejected %s requests', async (reason) => {
    const log = capture();
    const request = rpc('tools/list');
    if (reason === 'unauthorized') request.headers.set('Authorization', 'Bearer invalid');
    if (reason === 'origin') request.headers.set('Origin', 'https://untrusted.example');
    const response = await worker.fetch(request, { ...bindings, MCP_API_KEY: reason === 'configuration' ? undefined : apiKey });
    expect(response.status).toBe(reason === 'unauthorized' ? 401 : reason === 'origin' ? 403 : 503);
    await response.text();
    expect(log.spy).not.toHaveBeenCalled();
  });

  it('bounds the clone and preserves the SDK limit for a chunked body without Content-Length', async () => {
    const log = capture();
    const template = rpc('tools/call');
    const chunk = new TextEncoder().encode('x'.repeat(20 * 1024));
    const response = await worker.fetch(new Request(template.url, {
      method: 'POST', headers: template.headers,
      body: new ReadableStream({ start(controller) {
        controller.enqueue(chunk); controller.enqueue(chunk); controller.close();
      } }),
    }), bindings);
    expect(response.status).toBe(413);
    expect(await response.json()).toHaveProperty('error');
    expect(log.observation()).toEqual({ source: 'body_too_large', http_status: 413 });
  });

  it.each([
    ['Content-Type', 'text/plain', 415],
    ['Content-Length', String(32 * 1024 + 1), 413],
  ])('preserves the SDK pre-read rejection for %s', async (header, value, status) => {
    const log = capture();
    const template = rpc('tools/call');
    template.headers.set(header, value);
    const pull = vi.fn(() => new Promise<void>(() => undefined));
    const response = await worker.fetch(new Request(template.url, {
      method: 'POST', headers: template.headers,
      body: new ReadableStream({ pull }, { highWaterMark: 0 }),
    }), bindings);
    expect(response.status).toBe(status);
    expect(await response.json()).toHaveProperty('error');
    expect(pull).not.toHaveBeenCalled();
    expect(log.spy).not.toHaveBeenCalled();
  }, 1_000);

  it('does not log unsupported protocol strings or parser errors', async () => {
    const log = capture();
    const response = await worker.fetch(rpc('initialize', {
      protocolVersion: marker, capabilities: {}, clientInfo: { name: marker, version: marker },
    }), bindings);
    await response.text();
    expect(log.observation()).toMatchObject({ protocol: 'other' });
    expect(JSON.stringify(log.spy.mock.calls)).not.toContain(marker);
  });
});
