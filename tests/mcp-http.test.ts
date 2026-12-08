import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/index';

const apiKey = 'synthetic-mcp-key-at-least-32-characters';
const bindings: Env = { ...(env as unknown as Env), MCP_API_KEY: apiKey };
const protocolVersion = '2025-11-25';
const headers = {
  Authorization: `Bearer ${apiKey}`,
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
  'MCP-Protocol-Version': protocolVersion,
};

function rpc(method: string, params?: Record<string, unknown>, id: number | string = 1): Request {
  return new Request('https://example.test/mcp', {
    method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params && { params }) }),
  });
}

async function message(response: Response) {
  const text = await response.text();
  if (response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
    // These tools emit one terminal message and no progress notifications.
    const data = text.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim());
    expect(data).toHaveLength(1);
    return JSON.parse(data[0]);
  }
  return JSON.parse(text);
}

async function call(args: unknown, id: number | string = 1) {
  return worker.fetch(rpc('tools/call', { name: 'echo', arguments: args }, id), bindings);
}

describe('MCP HTTP connection', () => {
  it('initializes, acknowledges readiness, lists the tool and echoes the original text', async () => {
    const initialize = await worker.fetch(rpc('initialize', {
      protocolVersion, capabilities: {}, clientInfo: { name: 'synthetic-test-client', version: '1.0.0' },
    }), bindings);
    expect(initialize.status).toBe(200);
    expect(initialize.headers.get('Mcp-Session-Id')).toBeNull();
    expect(await message(initialize)).toMatchObject({ id: 1, result: {
      protocolVersion, serverInfo: { name: 'cosmetics-ad-review' }, capabilities: { tools: {} },
    } });
    const ready = await worker.fetch(new Request('https://example.test/mcp', {
      method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    }), bindings);
    expect(ready.status).toBe(202);
    expect(await ready.text()).toBe('');

    const list = await worker.fetch(rpc('tools/list', {}, 2), bindings);
    expect(list.status).toBe(200);
    const listed = await message(list);
    expect(listed.id).toBe(2);
    expect(listed.result.tools).toHaveLength(1);
    expect(listed.result.tools[0]).toMatchObject({ name: 'echo', inputSchema: {
      type: 'object', required: ['text'], additionalProperties: false,
    } });
    expect(listed.result.tools[0].description).toContain('연결 테스트');

    const text = '  120시간 보습\n* 시험 조건 확인  ';
    const response = await call({ text }, 3);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await message(response)).toMatchObject({ id: 3, result: {
      content: [{ type: 'text', text }], structuredContent: { text },
    } });
  });

  it.each([
    ['missing', {}], ['wrong type', { text: 123 }], ['null', { text: null }],
    ['empty', { text: '' }], ['whitespace', { text: ' \n\t ' }],
    ['too long', { text: '가'.repeat(2_001) }], ['unknown field', { text: '연결 확인', extra: true }],
  ])('rejects %s input without returning a successful echo', async (_name, args) => {
    const response = await call(args);
    expect(response.status).toBe(200);
    const result = await message(response);
    expect(result.id).toBe(1);
    expect(result.result.isError).toBe(true);
    expect(result.result.content[0].text).toEqual(expect.any(String));
    expect(result.result).not.toHaveProperty('structuredContent');
  });

  it('accepts the maximum text length', async () => {
    const text = '가'.repeat(2_000);
    expect(await message(await call({ text }))).toMatchObject({ result: { structuredContent: { text } } });
  });

  it('keeps concurrent call IDs and content separate', async () => {
    const values = ['첫 번째 문구', '두 번째 문구'];
    const responses = await Promise.all(values.map((text, index) => call({ text }, `call-${index}`)));
    for (const [index, response] of responses.entries()) {
      expect(await message(response)).toMatchObject({ id: `call-${index}`, result: {
        structuredContent: { text: values[index] },
      } });
    }
  });

  it.each([undefined, 'short', 'a'.repeat(513), 'invalid key with spaces over 32 characters'])('fails closed for invalid MCP configuration: %s', async (key) => {
    const response = await worker.fetch(rpc('tools/list'), { ...bindings, MCP_API_KEY: key });
    expect(response.status).toBe(503);
    expect((await message(response)).error.message).toContain('설정');
  });

  it.each(['', 'Bearer wrong-key', 'Basic credentials', `Bearer ${'a'.repeat(513)}`])('rejects unauthorized requests', async (authorization) => {
    const request = rpc('tools/list');
    request.headers.set('Authorization', authorization);
    const response = await worker.fetch(request, bindings);
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('Bearer');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.text()).not.toContain(apiKey);
  });

  it('does not accept the upload key as an MCP key', async () => {
    const request = rpc('tools/list');
    request.headers.set('Authorization', 'Bearer synthetic-upload-key-at-least-32-characters');
    expect((await worker.fetch(request, {
      ...bindings, UPLOAD_API_KEY: 'synthetic-upload-key-at-least-32-characters',
    })).status).toBe(401);
  });

  it.each(['https://untrusted.example', 'null', 'https://example.test.attacker.example'])('rejects a foreign Origin: %s', async (origin) => {
    const request = rpc('tools/list');
    request.headers.set('Origin', origin);
    expect((await worker.fetch(request, bindings)).status).toBe(403);
  });

  it('accepts the same Origin', async () => {
    const request = rpc('tools/list');
    request.headers.set('Origin', 'https://example.test');
    expect((await worker.fetch(request, bindings)).status).toBe(200);
  });

  it.each(['GET', 'DELETE', 'PUT', 'OPTIONS'])('does not expose a %s session or browser endpoint', async (method) => {
    const response = await worker.fetch(new Request('https://example.test/mcp', { method, headers }), bindings);
    expect(response.status).toBe(405);
  });

  it('returns a protocol error for unknown tools and malformed JSON', async () => {
    const unknown = await worker.fetch(rpc('tools/call', { name: 'not_registered', arguments: {} }), bindings);
    expect((await message(unknown)).error).toMatchObject({ code: -32602 });
    const malformed = await worker.fetch(new Request('https://example.test/mcp', {
      method: 'POST', headers, body: '{broken',
    }), bindings);
    expect(malformed.status).toBe(400);
    expect((await message(malformed)).error).toMatchObject({ code: -32700 });
  });

  it('limits the body before parsing even without Content-Length', async () => {
    const response = await call({ text: 'a'.repeat(33 * 1024) });
    expect(response.status).toBe(413);
    expect((await message(response)).error).toBeDefined();
  });
});
