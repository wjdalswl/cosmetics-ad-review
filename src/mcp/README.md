# MCP 최소 연결

담당: A. 기존 Cloudflare Worker의 `/mcp`에서 입력 문구를 그대로 반환하는 `echo` 도구를 제공합니다. 광고 검토·규정 검색·증빙 검증은 아직 연결하지 않았습니다. Cloudflare staging의 원격 호출과 Actions 재배포 후 Be My Agent의 `echo` 호출·결과 표시를 확인했습니다. 실서버 배포와 실제 광고 처리 도구 연결은 후속 작업입니다.

## 연결 정보

| 항목 | 값 |
| --- | --- |
| 로컬 주소 | `http://127.0.0.1:8787/mcp` |
| 전송 방식 | Streamable HTTP, 요청별 독립 처리(stateless) |
| 인증 | `Authorization: Bearer <MCP_API_KEY>` |
| 테스트 도구 | `echo` |
| 입력 | `{"text":"연결 확인"}` |
| 성공 결과 | 입력을 보존한 `content`와 `structuredContent.text` |

`@modelcontextprotocol/server`의 `createMcpHandler`를 사용합니다. 아래 예시는 MCP `2025-11-25` 초기 연결 순서를 따릅니다. 세션 ID를 발급하거나 저장하지 않으므로 뒤이은 호출에 `Mcp-Session-Id`는 필요하지 않습니다. 응답은 SSE(`text/event-stream`)로 올 수 있습니다.

`MCP_API_KEY`는 32~512자의 공백 없는 별도 비밀 값입니다. PDF 업로드용 `UPLOAD_API_KEY`, 신청별 증빙 조회용 `access_token`과 용도가 다릅니다. 세 값을 서로 바꿔 사용하지 않습니다. 원문·비밀 값은 Git, 프롬프트, 브라우저 코드나 로그에 넣지 않습니다.

## 로컬에서 호출하기

1. 저장소 루트에서 Node.js 22.12 이상으로 `npm ci`를 실행합니다.
2. `.env.example`을 `.dev.vars`로 복사하고 `MCP_API_KEY`를 설정합니다. 파일 업로드도 시험할 때는 `UPLOAD_API_KEY`를 별도로 설정합니다.
3. `npm run dev -- --ip 127.0.0.1 --port 8787`로 실행합니다. 로컬 Wrangler와 로컬 R2를 사용하며 원격 배포는 하지 않습니다.
4. 다른 터미널에서 아래를 실행합니다. `read`에서 `.dev.vars`에 넣은 MCP 키를 입력하고 Enter를 누릅니다. 입력값은 화면에 표시되지 않습니다.

```bash
read -rs MCP_API_KEY

mcp() {
  curl --silent --show-error --no-buffer --include \
    http://127.0.0.1:8787/mcp \
    -H "Authorization: Bearer $MCP_API_KEY" \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -H 'MCP-Protocol-Version: 2025-11-25' \
    --data-binary "$1"
}

# 1. 초기 연결: 서버 정보와 tools capability를 확인합니다.
mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"local-check","version":"1.0.0"}}}'

# 2. 초기화 완료 알림: 응답 본문 없이 수락합니다.
mcp '{"jsonrpc":"2.0","method":"notifications/initialized"}'

# 3. 도구 목록: echo와 필수 text 입력을 확인합니다.
mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 4. 도구 호출: 입력한 문구가 그대로 반환됩니다.
mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"echo","arguments":{"text":"120시간 보습 — 연결 테스트"}}}'

unset MCP_API_KEY
unset -f mcp
```

SSE 응답에서는 `data:` 다음 JSON을 확인합니다. 정상 호출의 `result`에는 다음 내용이 들어갑니다.

```json
{
  "content": [{ "type": "text", "text": "120시간 보습 — 연결 테스트" }],
  "structuredContent": { "text": "120시간 보습 — 연결 테스트" }
}
```

이 결과는 **통신 확인용 원문 반환**이며 광고 문구가 적합하다는 판정이 아닙니다. 입력의 앞뒤 공백·줄바꿈·숫자를 바꾸지 않습니다.

## 입력과 오류

- `text`는 필수 문자열이며, 공백만 있는 값·빈 값·2,000자 초과 값은 거부합니다. 길이는 JavaScript 문자열 길이(UTF-16 코드 단위)를 기준으로 합니다.
- `text` 외의 필드는 허용하지 않습니다. JSON 요청 본문은 최대 32 KiB입니다.
- 인증이 없거나 키가 다르면 도구 호출 전에 거부합니다. 키를 설정하지 않은 서버도 요청을 허용하지 않습니다.
- `Origin`이 없는 서버 간 요청을 허용합니다. `Origin`이 있으면 요청 주소의 origin과 정확히 같아야 합니다. 다른 사이트의 브라우저 요청을 위한 CORS나 OAuth는 현재 구현 범위가 아닙니다.

예를 들어 `tools/call`의 `arguments`를 `{}`, `{"text":123}`, `{"text":"   "}`로 보내면 HTTP 200이어도 `result.isError: true`와 오류 설명이 반환됩니다. 정상 결과에는 `structuredContent.text`가 있으므로 HTTP 상태만으로 성공을 판단하지 않습니다. 알 수 없는 도구나 잘못된 JSON은 JSON-RPC `error`로 반환됩니다.

전체 로컬 검사는 저장소 루트에서 `npm run check`로 실행합니다. 운영 배포 없이 타입·테스트·번들을 확인하는 명령입니다.

## 빌더 연결과 다음 작업

### 합성 PDF 파일 입력 확장 시험

`MCP_FILE_EXTENSION_PROBE="true"`인 환경의 `2026-07-28` 요청에서만 `probe_pdf_original`을 추가합니다. `server/discover`는 실험적 `io.modelcontextprotocol/files`의 `maxInlineBytes: 8192`를 광고하고 `tools/list`는 `file` 객체에 `x-mcp-file`을 표시합니다. 외부 업로드를 뜻하는 `upload`는 광고하지 않습니다. 기본 `echo`·인증·32KiB 요청 제한은 유지하며 legacy에는 추가 도구를 노출하지 않습니다.

시험에는 [지정된 합성 PDF](../../tests/fixtures/README.md)만 첨부합니다. 빌더가 원본을 `file.data`의 base64로 채우는지 확인하며 모델에게 base64·파일 참조를 생성하거나 추측하게 하지 않습니다. 결과와 `mcp_file_extension_probe` 로그는 일치 여부·고정된 결과 코드·수신 바이트 수만 담습니다. 본문이 없으면 `not_received`, 변조·재생성한 PDF는 `content_mismatch`입니다. 파일 저장·R2 연결·외부 전송·광고 검토는 하지 않습니다.

2026-12-08 원격 직접 호출은 원본 1,997 bytes에 `matched: true`를 반환했습니다. 반면 실제 빌더 Playground에서 같은 PDF를 첨부한 대조 호출은 `not_received`, `received_bytes: 0`이었습니다. 서버의 확장 광고·도구 스키마를 제공한 뒤에도 이번 채팅 첨부의 원본은 자동 연결되지 않았습니다. [실측 범위](../../builder/partner-setup.md#파일-확장-광고-후-원본-전달-적극-시험)를 참고하세요.

저장소의 두 플래그는 `false`이며 커밋 `96cf598`의 [종료 배포 #48085667240](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48085667240)도 완료했습니다. 원격 discovery에서 파일 확장이 사라지고 도구 목록은 echo만 남았으며, 직접 호출과 복원한 빌더 테스트 Agent의 echo 실행을 확인했습니다. 로컬·production의 기본값도 꺼짐입니다. 작은 파일의 inline 시험 결과만으로 대용량 외부 업로드나 다른 원본 전송 경로까지 불가능하다고 판단하지 않습니다. [파일 전송 draft](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/main/specification/draft/file-uploads.md)를 시험하는 도구이며 정식 증빙 접수 API가 아닙니다.

Be My Agent에서 Streamable HTTP와 비밀 인증 헤더를 설정하고 `echo` 목록 조회·호출·결과 표시를 확인했습니다. 2026-12-08 Actions의 staging 재배포 후에도 편집기 출력과 도구 실행 로그를 확인했습니다. 재현 절차는 [빌더 연결 안내](../../builder/README.md#재배포-후-연결-확인), 대상 커밋과 원격 검사 결과는 [배포 기록](../../docs/cloudflare-deployment.md#최초-actions-배포-확인-2026-12-08)에 남깁니다.

새 연결을 만들 때는 해당 환경의 `/mcp` 주소와 `Authorization: Bearer <MCP_API_KEY>`를 빌더의 서버 연결 설정에 넣습니다. 프롬프트에 키를 넣지 않습니다.

다음 작업은 빌더의 오류 표시 확인과 실제 광고 처리 도구 등록입니다. PDF 페이지 추출 모듈은 이미 `src/evidence/extract.ts`에 있지만 MCP 도구로 연결하지 않았습니다. A→B 요청 형식은 [공통 계약](../../docs/api-contract.md)을 사용합니다.

## 구현 참고

- [Cloudflare 공식 최소 MCP 예제](https://github.com/cloudflare/agents/tree/main/examples/mcp-server)
- [MCP HTTP 전송 규격](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)


## 별도 HTTP 업로드 시험

`MCP_FILE_UPLOAD_PROBE="true"`에서는 현대 프로토콜에 `probe_pdf_upload`를 제공하고 파일 확장의 `upload: {}`, `maxInlineBytes: 0`을 광고합니다. 이 플래그가 켜지면 inline 시험보다 우선합니다. 기본·production에서는 꺼져 있고 legacy에는 echo만 제공합니다.

지정 합성 PDF의 메타데이터를 받은 뒤 클라이언트가 업로드 지원을 선언했을 때만 `upload_required`를 반환합니다. 선언이 없으면 JSON-RPC `-32021`과 `requiredCapabilities`로 거절합니다. 모델이 원본 데이터·파일 참조·주소를 만들어 내도록 하지 않습니다.

업로드 대상은 같은 Worker의 `PUT /mcp/file-upload-probe`이며, 별도로 서명한 2분 토큰을 전용 헤더에 담고 `credentials: omit`을 사용합니다. 기존 MCP 인증 키는 보내지 않습니다. 원본 1,997 bytes의 해시·PDF 형식을 검사한 뒤 바이트를 버리고 R2에 만료 시각이 있는 수신 확인 기록만 남깁니다. 이후 같은 인자와 서명된 `requestState`로 재호출하면 실제 수신 기록을 대조합니다. 만료·위조·인자 변경은 거절하고, 시간별 정리 작업이 만료 기록을 삭제합니다.

결과와 `mcp_file_upload_probe` 로그는 고정 결과 코드·바이트 수만 포함합니다. URL·토큰·본문·파일명·파일 ID는 로그나 모델용 content에 넣지 않습니다. 이 도구는 전송 지원 확인용이며 정식 증빙 접수 기능은 아닙니다. 직접 호출과 빌더 채팅 첨부 결과는 [설정·실측 기록](../../builder/partner-setup.md)에서 구분합니다.

2026-12-09 직접 호출은 별도 PUT 후 원본 1,997 bytes 일치까지 통과했지만 빌더 대조 호출은 업로드 지원 선언 없이 -32021로 종료됐습니다. 종료 배포 `9b6320e`에서 시험 플래그를 모두 끄고 원격·빌더 echo 복원을 확인했습니다. 원본 PDF 전달은 미완료입니다.


## 채팅 내부 파일 선택 UI 시험

`MCP_APPS_UI_PROBE="true"`이면 `probe_inline_file_ui` 도구가 `ui://cosmetics-probe/file-picker.html` 리소스를 제안합니다. MIME은 `text/html;profile=mcp-app`이며 legacy·modern 프로토콜 모두 제공합니다. 여러 시험 플래그를 켜도 Apps → 별도 HTTP 업로드 → inline 파일 순으로 하나의 시험만 선택합니다. 기본·production에서는 꺼져 있습니다.

이 리소스는 파일 선택창과 선택한 파일의 이름·크기만 표시합니다. 파일 내용 읽기·업로드·저장·외부 연결은 하지 않으며, CSP의 허용 도메인은 모두 비어 있습니다. 기존 인증·Origin·요청 크기 제한을 유지합니다. `mcp_apps_ui_probe` 로그는 `tool_called` 또는 `resource_read` 단계만 기록합니다.

도구가 호출됐다는 사실과 빌더가 화면을 표시했다는 사실을 구분합니다. 실제 확인 순서는 도구 메타데이터 → 빌더의 리소스 조회 → 채팅 내부 화면 표시 → 합성 PDF 선택 후 이름·크기 표시입니다. 원격 직접 `resources/read`는 서버 제공 기능만 검증하며 빌더의 UI 지원이나 원본 전달 성공을 증명하지 않습니다. 현재 창은 업로드 기능이 없으므로 원본 전달 완료로 처리하지 않습니다.

2026-12-09 Playground 실측에서 도구는 호출됐지만 UI 리소스 조회와 선택창 표시는 관찰되지 않았습니다. 직접 원격 리소스 제공은 성공했으며, 두 결과를 [실측 기록](../../builder/partner-setup.md#채팅-내부-mcp-apps-선택창-실측)에 구분했습니다. 시험 후 저장소 플래그는 false로 되돌렸습니다.


## 이미지 원본 전달 시험

기존 `MCP_FILE_EXTENSION_PROBE="true"`에서는 현대 프로토콜에 `probe_png_original`도 제공합니다. 지정된 [합성 PNG](../../tests/fixtures/README.md#이미지-원본-전달-png)만 사용하며, 모델이 이미지를 해석하는 기능과 MCP 서버의 원본 수신을 구분합니다. 기본·production에서는 꺼져 있습니다.

입력은 선택적 `file`(`x-mcp-file`, `image/png`) 또는 `image_url`입니다. 원본 데이터나 참조를 받지 못하면 빈 인자로 호출해 `not_received`를 반환합니다. 원본 파일의 base64 또는 PNG data URL이 오면 크기·PNG 서명·SHA-256을 검사해 `matched` 또는 불일치를 반환합니다. 유효한 HTTPS URL은 `reference_only`로 보고 자동으로 내려받지 않습니다. 그 외 참조는 `invalid_reference`로 구분합니다. 모델에게 파일 데이터·주소·식별자를 생성하거나 추측하게 하지 않습니다.

원문·주소·메타데이터를 저장하거나 되돌려주지 않으며 `mcp_image_extension_probe`에는 고정 결과 코드와 수신 바이트 수만 남깁니다. 주소만 받았거나 모델이 그림을 설명한 경우를 원본 전송 성공으로 표시하지 않습니다.

2026-12-09 실제 빌더 Playground는 PNG의 색 배치를 정확히 설명했지만, `probe_png_original` 호출 결과는 `not_received`, 0 bytes였습니다. 참조 URL도 없었습니다. 서버 직접 수신과 빌더 전달을 [실측 기록](../../builder/partner-setup.md#이미지-원본-전달-실측)에서 구분합니다. 시험 후 저장소 플래그는 모두 false로 되돌렸습니다.
