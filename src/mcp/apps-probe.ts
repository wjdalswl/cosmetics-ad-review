import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

export const APPS_PROBE_URI = 'ui://cosmetics-probe/file-picker.html';
export const APPS_PROBE_MIME = 'text/html;profile=mcp-app';
const resourceMeta = { ui: {
  csp: { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] },
  prefersBorder: true,
} };

// This static resource never receives credentials, user text or file bytes.
export const APPS_PROBE_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>채팅 안 PDF 선택 확인</title>
<style>
:root{font-family:system-ui,sans-serif;color-scheme:light dark}
body{margin:0;padding:20px;line-height:1.5;background:Canvas;color:CanvasText}
h1{font-size:18px;margin:0 0 8px}
p{margin:8px 0;font-size:14px}
label{display:block;font-weight:600;margin:18px 0 8px}
input{max-width:100%;font:inherit}
output{display:block;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:14px;padding:12px;border:1px solid GrayText;border-radius:8px}
small{display:block;margin-top:12px;color:GrayText}
</style>
</head>
<body>
<h1>채팅 안 PDF 선택 확인</h1>
<p>합성 PDF만 선택하세요. 파일 이름과 크기만 이 창에 표시합니다.</p>
<p><strong>파일 내용은 읽거나 전송·저장하지 않습니다.</strong></p>
<label for="pdf-picker">시험용 PDF 선택</label>
<input id="pdf-picker" type="file" accept="application/pdf">
<output id="file-info" aria-live="polite">선택한 파일이 없습니다.</output>
<small id="host-status">호스트 연결 확인 중</small>
<script>
(() => {
  const picker = document.getElementById('pdf-picker');
  const info = document.getElementById('file-info');
  const status = document.getElementById('host-status');
  const version = '2026-01-26';
  const initId = 'cosmetics-ui-initialize';
  let parentOrigin;
  let initialized = false;
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  picker.addEventListener('change', () => {
    const file = picker.files && picker.files[0];
    info.textContent = file ? file.name + '\\n' + file.size + ' bytes · 이 창에서만 표시' : '선택한 파일이 없습니다.';
  });
  if (window.parent === window) {
    status.textContent = '독립 미리보기 · 빌더 내부 표시 여부는 별도 확인이 필요합니다.';
    return;
  }
  function send(message) {
    // An opaque sandbox origin cannot be used as targetOrigin. Only fixed
    // handshake/ping messages are sent; file metadata never leaves this frame.
    window.parent.postMessage(message, parentOrigin && parentOrigin !== 'null' ? parentOrigin : '*');
  }
  window.addEventListener('message', event => {
    if (event.source !== window.parent || (parentOrigin !== undefined && event.origin !== parentOrigin)) return;
    const message = event.data;
    if (!isRecord(message) || message.jsonrpc !== '2.0') return;
    if (!initialized) {
      if (message.id !== initId || !isRecord(message.result) || Object.hasOwn(message, 'error')) return;
      const result = message.result;
      if (result.protocolVersion !== version || !isRecord(result.hostCapabilities) ||
          !isRecord(result.hostInfo) || typeof result.hostInfo.name !== 'string' ||
          typeof result.hostInfo.version !== 'string') return;
      parentOrigin = event.origin;
      initialized = true;
      send({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
      status.textContent = '호스트 연결 확인됨 · 파일은 전송하지 않습니다.';
      return;
    }
    const validId = typeof message.id === 'number' && Number.isFinite(message.id) ||
      typeof message.id === 'string' && message.id.length <= 128;
    if (message.method === 'ping' && validId) {
      send({ jsonrpc: '2.0', id: message.id, result: {} });
    }
    // Host content, CSS, URLs and tool messages are deliberately not applied.
  });
  send({ jsonrpc: '2.0', id: initId, method: 'ui/initialize', params: {
    protocolVersion: version, appInfo: { name: 'cosmetics-file-picker-probe', version: '0.1.0' },
    appCapabilities: { availableDisplayModes: ['inline'] }
  } });
})();
</script>
</body>
</html>`;

export function registerAppsProbe(server: McpServer): void {
  server.registerResource('cosmetics-file-picker-probe', APPS_PROBE_URI, {
    title: '채팅 안 PDF 선택 확인', mimeType: APPS_PROBE_MIME, _meta: resourceMeta,
  }, async () => {
    console.info('mcp_apps_ui_probe', JSON.stringify({ phase: 'resource_read' }));
    return { contents: [{ uri: APPS_PROBE_URI, mimeType: APPS_PROBE_MIME, text: APPS_PROBE_HTML, _meta: resourceMeta }] };
  });
  server.registerTool('probe_inline_file_ui', {
    title: '채팅 안 파일 선택창 표시 시험',
    description: '채팅 내부에 파일 선택 UI 리소스를 제안하는 시험입니다. 파일을 읽거나 업로드하지 않습니다. 도구 호출 성공만으로 화면 표시 성공을 주장하지 마세요. UI가 표시되지 않으면 텍스트 안내만 나올 수 있습니다.',
    inputSchema: z.object({}).strict(),
    _meta: { ui: { resourceUri: APPS_PROBE_URI, visibility: ['model'] }, 'ui/resourceUri': APPS_PROBE_URI },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async () => {
    console.info('mcp_apps_ui_probe', JSON.stringify({ phase: 'tool_called' }));
    return {
      content: [{ type: 'text', text: '채팅 안 파일 선택 UI를 요청했습니다. 선택창이 보이지 않으면 이 클라이언트의 화면 표시 기능은 확인되지 않은 상태입니다. 파일을 읽거나 전송하지 않습니다.' }],
      structuredContent: { ui_resource_offered: true, render_verified: false },
    };
  });
}
