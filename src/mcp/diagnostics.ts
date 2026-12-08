import { CLIENT_CAPABILITIES_META_KEY, isJsonContentType, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';

export const MAX_MCP_REQUEST_BYTES = 32 * 1024;
const PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28']);
const FILE_FIELDS = ['file', 'files', 'attachments', 'file_id', 'file_ids', 'file_url', 'file_path', 'image', 'images', 'image_url', 'data', 'url'];

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function hasFileField(value: Record<string, unknown> | undefined): boolean {
  return value !== undefined && FILE_FIELDS.some((key) => Object.hasOwn(value, key));
}

function summarize(body: unknown) {
  const message = record(body);
  const phase = message?.method;
  if (phase !== 'initialize' && phase !== 'server/discover' && phase !== 'tools/list' && phase !== 'tools/call') return undefined;
  const params = record(message?.params);
  const meta = record(params?._meta);
  const initialize = phase === 'initialize';
  const caps = record(initialize ? params?.capabilities : meta?.[CLIENT_CAPABILITIES_META_KEY]);
  const version = initialize ? params?.protocolVersion : meta?.[PROTOCOL_VERSION_META_KEY];
  const extensions = record(caps?.extensions);
  const ui = record(extensions?.['io.modelcontextprotocol/ui']);
  const files = record(extensions?.['io.modelcontextprotocol/files']);
  const elicitation = record(caps?.elicitation);
  // No values or arbitrary key names from a request may enter this diagnostic.
  return {
    phase,
    source: caps === undefined ? 'absent_on_request' : initialize ? 'initialize' : 'request_envelope',
    protocol: typeof version === 'string' && PROTOCOL_VERSIONS.has(version) ? version : version === undefined ? 'absent' : 'other',
    ui_declared: ui !== undefined,
    ui_html_declared: Array.isArray(ui?.mimeTypes) && ui.mimeTypes.includes('text/html;profile=mcp-app'),
    files_declared: files !== undefined,
    files_upload_declared: record(files?.upload) !== undefined,
    files_download_declared: record(files?.download) !== undefined,
    elicitation_form_declared: elicitation !== undefined && (record(elicitation.form) !== undefined || Object.keys(elicitation).length === 0),
    elicitation_url_declared: record(elicitation?.url) !== undefined,
    roots_declared: record(caps?.roots) !== undefined,
    metadata_file_fields_present: hasFileField(meta),
    argument_file_fields_present: hasFileField(record(params?.arguments)),
  };
}

/** Observe only a bounded clone. The original request still goes through every SDK check. */
export async function observeMcpRequest(request: Request) {
  if (request.method !== 'POST' || !request.body) return undefined;
  // Match the SDK's pre-read rejections, including its media-type parser.
  // A rejected request may have a body that never produces data.
  if (!isJsonContentType(request.headers.get('Content-Type'))
    || Number(request.headers.get('Content-Length')) > MAX_MCP_REQUEST_BYTES) return undefined;
  const reader = request.clone().body!.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_MCP_REQUEST_BYTES) {
        // Awaiting cancellation of one tee branch can block the unread original.
        void reader.cancel().catch(() => undefined);
        return { source: 'body_too_large' };
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    return summarize(JSON.parse(text));
  } catch {
    void reader.cancel().catch(() => undefined);
    return { source: 'unreadable_body' };
  } finally {
    reader.releaseLock();
  }
}
