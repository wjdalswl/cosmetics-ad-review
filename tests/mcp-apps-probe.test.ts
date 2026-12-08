import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { APPS_PROBE_HTML, APPS_PROBE_MIME, APPS_PROBE_URI } from '../src/mcp/apps-probe';

const key = 'synthetic-apps-probe-key-at-least-32-characters';
const bindings: Env = { ...(env as unknown as Env), MCP_API_KEY: key, MCP_APPS_UI_PROBE: 'true' };
function rpc(method: string, params: Record<string, unknown> = {}, modern = true) {
  const name = method === 'resources/read' ? params.uri : method === 'tools/call' ? params.name : undefined;
  return new Request('https://example.test/mcp', {
    method: 'POST', headers: {
      Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': modern ? '2026-07-28' : '2025-11-25',
      ...(modern ? { 'MCP-Method': method, ...(name ? { 'MCP-Name': String(name) } : {}) } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, ...(modern ? { _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    } } : {}) } }),
  });
}
async function read(response: Response) {
  expect(response.status).toBe(200);
  const text = await response.text();
  const sse = text.split(/\r?\n/).find(line => line.startsWith('data:'));
  return JSON.parse(sse ? sse.slice(5).trim() : text);
}
afterEach(() => vi.restoreAllMocks());

describe('MCP Apps file picker resource probe', () => {
  it.each([true, false])('publishes the same tool and static HTML over modern=%s', async modern => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const tools = await read(await worker.fetch(rpc('tools/list', {}, modern), bindings));
    expect(tools.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo', 'probe_inline_file_ui']);
    expect(tools.result.tools[1]._meta).toEqual({
      ui: { resourceUri: APPS_PROBE_URI, visibility: ['model'] }, 'ui/resourceUri': APPS_PROBE_URI,
    });
    const listing = await read(await worker.fetch(rpc('resources/list', {}, modern), bindings));
    expect(listing.result.resources).toHaveLength(1);
    expect(listing.result.resources[0]).toMatchObject({ uri: APPS_PROBE_URI, mimeType: APPS_PROBE_MIME });
    expect(listing.result.resources[0]._meta.ui.csp).toEqual({
      connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [],
    });
    const response = await worker.fetch(rpc('resources/read', { uri: APPS_PROBE_URI }, modern), bindings);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const resource = await read(response);
    expect(resource.result.contents).toEqual([{
      uri: APPS_PROBE_URI, mimeType: APPS_PROBE_MIME, text: APPS_PROBE_HTML,
      _meta: listing.result.resources[0]._meta,
    }]);
    expect(log.mock.calls).toEqual([['mcp_apps_ui_probe', '{"phase":"resource_read"}']]);
  });

  it('returns a meaningful fallback without claiming that the UI rendered', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const output = await read(await worker.fetch(rpc('tools/call', { name: 'probe_inline_file_ui', arguments: {} }), bindings));
    expect(output.result.structuredContent).toEqual({ ui_resource_offered: true, render_verified: false });
    expect(output.result.content[0].text).toContain('선택창이 보이지 않으면');
    expect(log.mock.calls).toEqual([['mcp_apps_ui_probe', '{"phase":"tool_called"}']]);
    const echoed = await read(await worker.fetch(rpc('tools/call', { name: 'echo', arguments: { text: '  echo\n' } }), bindings));
    expect(echoed.result.structuredContent).toEqual({ text: '  echo\n' });
  });

  it('contains only a local picker and a restricted host handshake', () => {
    expect(APPS_PROBE_HTML).toContain('type="file" accept="application/pdf"');
    expect(APPS_PROBE_HTML).toContain("connect-src 'none'");
    expect(APPS_PROBE_HTML).toContain("form-action 'none'");
    expect(APPS_PROBE_HTML).toContain("event.source !== window.parent");
    expect(APPS_PROBE_HTML).toContain("event.origin !== parentOrigin");
    expect(APPS_PROBE_HTML).toContain("method: 'ui/initialize'");
    expect(APPS_PROBE_HTML).toContain("method: 'ui/notifications/initialized'");
    expect(APPS_PROBE_HTML).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|FileReader|\.arrayBuffer\s*\(|\.innerHTML|<form\b|<iframe\b|<script[^>]+src=/i);
    expect(APPS_PROBE_HTML).not.toContain(key);
  });

  it.each([undefined, 'false', 'TRUE'])('keeps the UI unavailable unless the flag is exactly true: %s', async flag => {
    const disabled = { ...bindings, MCP_APPS_UI_PROBE: flag };
    const listed = await read(await worker.fetch(rpc('tools/list'), disabled));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
    const unavailable = await worker.fetch(rpc('resources/read', { uri: APPS_PROBE_URI }), disabled);
    expect(unavailable.status).toBe(404);
    expect((await unavailable.json() as { error?: unknown }).error).toBeDefined();
  });

  it('selects the Apps profile ahead of other probes and does not expose their upload route', async () => {
    const mixed = { ...bindings, MCP_FILE_UPLOAD_PROBE: 'true', MCP_FILE_EXTENSION_PROBE: 'true' };
    const listed = await read(await worker.fetch(rpc('tools/list'), mixed));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo', 'probe_inline_file_ui']);
    expect((await worker.fetch(new Request('https://example.test/mcp/file-upload-probe', { method: 'PUT' }), mixed)).status).toBe(404);
  });

  it('keeps authentication, Origin and body-limit checks ahead of the resource and tool', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const unauthorized = rpc('resources/read', { uri: APPS_PROBE_URI }); unauthorized.headers.delete('Authorization');
    expect((await worker.fetch(unauthorized, bindings)).status).toBe(401);
    const foreign = rpc('resources/read', { uri: APPS_PROBE_URI }); foreign.headers.set('Origin', 'https://foreign.example');
    expect((await worker.fetch(foreign, bindings)).status).toBe(403);
    const large = rpc('tools/call', { name: 'probe_inline_file_ui', arguments: { text: 'a'.repeat(33 * 1024) } });
    expect((await worker.fetch(large, bindings)).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });
});
