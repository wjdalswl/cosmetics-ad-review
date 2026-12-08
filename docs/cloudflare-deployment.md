# Cloudflare 환경 분리와 수동 배포

담당: A. 동일한 코드를 테스트(`staging`)와 실서버(`production`)에 각각 배포합니다. 두 환경은 Worker·R2 버킷·인증 키를 분리합니다. GitHub의 자동 CI 검사는 유지하고, **배포는 두 환경 모두 수동**으로 실행합니다.

## 환경과 실행 주체

| 환경 | Worker 이름 | 비공개 R2 버킷 | 갱신 시점 |
| --- | --- | --- | --- |
| 로컬 | `cosmetics-ad-review-local` | Wrangler 로컬 R2 | `npm run dev` |
| 테스트 | `cosmetics-ad-review-staging` | `cosmetics-ad-review-staging-evidence` | 명시적인 테스트 배포 |
| 실서버 | `cosmetics-ad-review-production` | `cosmetics-ad-review-production-evidence` | 명시적인 실서버 배포 |

`src/index.ts`의 Worker가 `/mcp`와 `/api/evidence`를 처리합니다. 현재 MCP 도구는 입력을 그대로 반환하는 `echo` 하나입니다. Cloudflare가 원격 프로그램을 실행하므로 개발자 컴퓨터를 계속 켜둘 필요가 없습니다. `main`에 머지하면 검사만 자동 실행되며 서버는 바뀌지 않습니다.

Wrangler의 R2 바인딩과 `vars`는 환경 사이에서 상속되지 않으므로 각 환경에 명시했습니다. 코드에서는 모두 `env.EVIDENCE_BUCKET`을 사용하지만 실제 저장소는 다릅니다. 한 환경에서 받은 파일 ID·신청 토큰은 다른 환경의 파일 조회에 사용할 수 없습니다. 기본 설정은 로컬용이며 원격 배포 명령에는 반드시 `--env`를 붙입니다.

## 브랜치 운영

`main`은 A·B 개발 결과를 합치는 통합 브랜치입니다. 작업 브랜치는 계속 `main`에서 만들고 `main`으로 PR을 보냅니다. 검증된 버전을 운영에 반영할 때만 **`main → production` PR**을 **Create a merge commit**으로 병합하고 production 수동 배포를 실행합니다. 기능 PR의 squash 병합 방식은 유지합니다. 기본 브랜치는 `main`으로 유지하므로 기존 이슈·PR 흐름을 옮길 필요가 없습니다.

`production` 브랜치는 최초에 현재 main에서 분기하지만, 브랜치 생성 자체가 서비스 완성이나 실서버 배포를 뜻하지 않습니다. 배포 설정은 main에 반영되었습니다. production 브랜치에서도 해당 워크플로를 실행하려면 검증한 main을 릴리스 PR로 반영해야 합니다. 브랜치별 배포 규칙은 GitHub Environment가 제한하며, PR 리뷰 규칙과는 별개입니다.

## 최초 환경 준비: 로컬 Wrangler로 배포하기

아래는 최초 Worker와 버킷을 준비할 때의 절차입니다. staging은 이미 준비되어 있으므로 일상적인 재배포에는 아래 Actions 절차를 사용합니다. Node.js 22.12 이상을 사용합니다.

```bash
npm ci
npx wrangler login --scopes account:read user:read workers:write workers_scripts:write
npx wrangler whoami
npx wrangler r2 bucket list
# 대상 계정에 없을 때만 생성합니다.
npx wrangler r2 bucket create cosmetics-ad-review-staging-evidence
```

로그인·권한 승인과 최초 R2 구독 활성화는 계정 소유자가 직접 진행합니다. 여러 계정에 접근할 수 있다면 `CLOUDFLARE_ACCOUNT_ID`로 대상을 지정합니다. 버킷은 Standard로 생성하고 public access·`r2.dev`를 켜지 않습니다.

테스트용 `MCP_API_KEY`와 `UPLOAD_API_KEY`를 서로 다른 임의 값으로 생성해 Git에서 제외된 `.dev.vars.staging.deploy.json`에 보관합니다. 키 이름은 아래와 같으며 **예시 값을 실제 키로 사용하지 않습니다.** 파일 권한은 소유자만 읽을 수 있게 설정합니다. 기존 키 파일이 있으면 덮어쓰지 않습니다.

```json
{
  "MCP_API_KEY": "<테스트 환경 전용 임의 키>",
  "UPLOAD_API_KEY": "<테스트 환경 전용 별도 임의 키>"
}
```

두 키는 각각 32바이트 난수를 64자 16진수로 생성하면 됩니다. 실제 키를 명령 인자·로그·문서·프롬프트에 넣지 않습니다. `.dev.vars.*`는 `.gitignore`에 포함됩니다. 배포 파일은 Wrangler가 자동으로 읽는 로컬 `.dev.vars`와 구분합니다.

```bash
npm run check
npx wrangler deploy --env staging --secrets-file .dev.vars.staging.deploy.json
```

배포 결과의 HTTPS 주소에 `/mcp`를 붙이면 빌더에 연결할 MCP 주소가 됩니다. `--secrets-file`은 코드와 키를 함께 등록합니다. 이후 같은 환경의 코드만 갱신할 때는 `npx wrangler deploy --env staging`을 사용하며 기존 secret은 유지됩니다.

각 원격 환경은 증빙 보관 기간 7일과 매시간 정리 Cron(`0 * * * *`)을 갖습니다. 만료된 증빙은 즉시 조회가 차단되고 다음 성공한 정리 실행에서 물리 삭제됩니다. Cron 등록 확인과 실제 예약 실행 관찰은 구분합니다.

## GitHub Actions에서 환경을 선택해 배포하기

Actions의 **Deploy Cloudflare Worker → Run workflow**에서 실행합니다. staging의 인증 설정과 실제 배포를 확인했으며, production은 별도로 준비합니다.

1. 테스트 배포는 **Use workflow from**에서 `main` 또는 작업 브랜치(`#번호/a-기능`, `#번호/b-기능`)를 선택합니다. 실서버 배포는 `production` 브랜치를 선택합니다.
2. `target_environment`에서 `staging` 또는 `production`을 선택합니다.
3. 선택한 브랜치의 실행 당시 커밋을 고정해 검사한 뒤 해당 커밋을 선택한 환경에 배포합니다. `production` 환경은 `production` 브랜치만 허용합니다. 검사 실패 시 배포하지 않습니다.

실행 후 해당 브랜치가 바뀌어도 이미 선택한 배포 커밋은 바뀌지 않습니다. 같은 환경의 배포는 동시에 실행하지 않습니다. 수동 실행 자체가 배포 시작이며 별도의 승인자 지정은 현재 구성에 포함하지 않습니다.

GitHub 저장소 Settings → Environments에 `staging`, `production`을 각각 만들고 **Deployment branches and tags → Selected branches and tags**에서 브랜치 규칙을 설정합니다. `staging`은 `main`, `#*/a-*`, `#*/b-*`를, `production`은 `production`만 허용합니다. 태그 규칙은 추가하지 않습니다. 테스트 배포 키는 선택한 작업 브랜치의 코드에서도 사용되므로 팀이 관리하는 브랜치만 배포합니다. 다음 설정은 각 GitHub Environment에 따로 넣습니다.

| 이름 | GitHub 설정 | 의미 |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Environment variable | 배포할 Cloudflare 계정 ID. 같은 계정을 쓰면 두 환경 값이 같음 |
| `CLOUDFLARE_API_TOKEN` | Environment secret | GitHub Actions가 Worker를 배포할 권한. 로컬 Wrangler 로그인 토큰과 별개 |
| `MCP_API_KEY` | Environment secret | 해당 환경의 MCP 호출 키 |
| `UPLOAD_API_KEY` | Environment secret | 해당 환경의 증빙 업로드 키 |

**MCP·업로드 키는 환경마다 다른 값을 사용합니다.** 기존에 로컬에서 배포한 환경은 같은 키를 등록해 의도치 않은 키 교체를 피합니다. 토큰은 채팅이나 Git에 붙여넣지 않고 GitHub secret에 직접 등록합니다. 워크플로는 임시 JSON 파일로 Worker secret을 전달하고 종료 시 제거합니다.

배포에는 **Account API token → Specified Workers → 해당 환경 Worker만 선택 → Editor** 권한을 사용합니다. staging은 `cosmetics-ad-review-staging`만 허용하며 production용 토큰과 분리합니다. 기존 Worker의 코드·secret·Cron 변경과 기존 R2 바인딩을 포함한 배포에 별도 R2 Read/Edit 또는 Zone 권한은 필요하지 않습니다. 버킷 생성이나 객체 직접 조회는 이 배포 토큰의 역할에 포함하지 않습니다. [Workers 권한](https://developers.cloudflare.com/workers/authorization/workers/), [계정 토큰 생성](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)을 참고하세요.

처음 생성하는 Worker는 개별 Worker 범위 토큰으로 만들 수 없습니다. 실서버 첫 배포 전에는 계정 소유자가 `cosmetics-ad-review-production-evidence` 버킷과 production 전용 키를 준비하고, Worker 생성 권한으로 `cosmetics-ad-review-production`을 최초 배포합니다. 이후 해당 Worker만 선택한 Editor 토큰을 GitHub production 환경에 등록해 수동 재배포합니다. **환경 설정 파일이나 GitHub Environment를 만든 것만으로 실서버가 실행되지는 않습니다.**

## 원격 검증과 빌더 연결

[MCP 호출 예시](../src/mcp/README.md)의 주소를 해당 환경의 `/mcp` 주소로 바꾸고 그 환경의 키로 확인합니다.

- `initialize`와 `tools/list`가 성공하고 `echo`를 찾을 수 있어야 합니다.
- `tools/call`은 공백·줄바꿈을 포함한 원문을 그대로 반환해야 합니다.
- `text` 누락은 `result.isError: true`, 인증 누락·잘못된 키는 HTTP 401이어야 합니다.
- 합성 PDF 한 개를 업로드하고 신청별 토큰으로 조회해 원본 바이트가 일치하는지 확인합니다. 키·업로드 응답의 `access_token`은 로그에 남기지 않습니다.

작은 PDF 한 개의 성공은 최대 40MiB 업로드·동시 요청·대량 정리 성능 검증과 다릅니다. 실제 빌더의 인증 헤더·도구 호출·결과 표시는 [빌더 체크리스트](../builder/README.md)에서 별도로 확인합니다.

## 일시적인 MCP 클라이언트 기능 진단

`MCP_CAPABILITY_DIAGNOSTICS="true"`일 때만 인증을 통과한 MCP 요청의 지원 선언을 `mcp_client_capability_probe` 이벤트로 기록합니다. 초기 선언 관찰은 커밋 `68faf43`의 [종료 배포 #48082567139](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48082567139)로 마쳤고, 아래 파일 확장 시험에서 다시 켰습니다. 커밋 `96cf598`의 [종료 배포 #48085667240](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48085667240)를 완료해 원격 staging의 진단·파일 시험 두 플래그를 모두 껐습니다. 원격 discovery의 파일 확장과 도구 목록의 `probe_pdf_original`이 사라지고 `echo`가 정상 동작하는지 확인했습니다. 빌더 리소스도 echo 1개로 갱신하고 기존 테스트 Agent의 복원 후 실행까지 확인했습니다. 로컬·production의 기본값도 꺼짐입니다.

로그에는 허용된 프로토콜 버전·지원 여부·진단 출처·HTTP 상태만 담습니다. 요청 본문, 토큰, 파일명·경로·URL, 사용자 문구와 식별자는 출력하지 않습니다. Wrangler tail을 볼 때도 이 이벤트의 요약만 필터링하고 tail의 전체 요청 정보를 출력·저장하지 않습니다. 기존 32KiB 요청 제한·인증·echo·SSE 응답은 유지합니다.

legacy 클라이언트는 `initialize`와 실제 `tools/call`을 구분해서 관찰합니다. 현재 legacy stateless 서버는 호출마다 새로 생성되므로 `absent_on_request`는 지원하지 않는다는 뜻이 아니라 그 호출에 선언이 없다는 뜻입니다. 최신 프로토콜은 요청별 `_meta`의 선언을 확인합니다. 파일 관련 필드 진단은 정해 둔 키의 존재만 확인하므로 `false`만으로 모든 파일 전달 경로가 없다고 단정하지 않습니다.

2026-12-08 커밋 `6454a64`를 [GitHub Actions #48081542646](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48081542646)으로 staging에 배포한 뒤 기존 MCP 테스트 Agent의 편집기 echo와 Playground 합성 PDF 첨부를 실행했습니다. `tools/list`·`tools/call`은 HTTP 200이었고, `2026-07-28` 프로토콜의 `request_envelope`에서 지원 선언을 확인했습니다. 이 방식에는 별도 `initialize` 관찰이 필요하지 않았습니다.

초기 실측 요청은 파일 전송 확장·MCP Apps HTML UI·elicitation·roots를 선언하지 않았습니다. 당시 서버도 파일 확장을 광고하지 않았으므로 그 결과만으로 클라이언트 미지원을 판단할 수 없습니다. PDF 추출 본문 표시 역시 원본 전송 성공을 뜻하지 않습니다.

이후 `6ce992e`를 [적극 시험 배포 #48084301581](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48084301581)로 배포해 inline 8KiB 광고와 `x-mcp-file` 도구를 제공했습니다. 원격 직접 호출은 합성 원본 1,997 bytes와 일치했지만, 빌더 Playground의 실제 대조 호출은 HTTP 200·`not_received`·0 bytes였습니다. 빌더의 `server/discover` 호출도 확인했습니다. [적극 시험 결과와 한계](../builder/partner-setup.md#파일-확장-광고-후-원본-전달-적극-시험)를 참고하며, 이를 플랫폼 전체 또는 대용량 외부 업로드의 미지원으로 확대하지 않습니다.

MCP Apps의 HTML UI 지원이나 파일 확장 선언은 후속 원본 PDF 전송 테스트의 조건이며 전송 성공 자체가 아닙니다. [MCP Apps 명세](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx), [파일 전송 draft](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/main/specification/draft/file-uploads.md)를 참고합니다.

## 공모전 제출 버전 운영

공모전 제출 주소는 Cloudflare의 MCP 주소가 아니라 **빌더에 배포한 에이전트의 운영 엔드포인트**입니다. 제출용 빌더는 production에, 개발용 빌더는 staging에 연결합니다. 테스트 환경 배포만으로 작품 제출이 완료되지 않습니다.

[공식 공모전 규정](https://arena.aifactory.space/bemyagent)에 따라 제출 에이전트는 결과 발표일인 2026년 12월 21일까지 실행 가능하게 유지하고 수정하지 않습니다. 제출 버전을 고정한 뒤에는 production 수동 배포도 실행하지 않고, 추가 개발은 staging에서 확인합니다. 코드 자체가 대회 기간 배포를 자동 차단하지는 않습니다. 보완 요청 등 예외는 운영사무국 안내에 따릅니다.

증빙은 7일 후 만료되므로 오늘 올린 임시 파일 ID를 심사용 고정 입력으로 사용하지 않습니다. 심사 시 새 PDF를 업로드해 검토할 수 있어야 합니다.

## 최초 Actions 배포 확인 (2026-12-08)

아래는 최초 Actions 배포 기록입니다. 이후 파일 전달 조사 배포와 시험 종료 설정의 재배포 여부는 위 진단 절차에서 따로 관리합니다.

| 항목 | 확인한 값 |
| --- | --- |
| 배포 환경 | staging / `cosmetics-ad-review-staging` |
| 실행 | [GitHub Actions #48047519831](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48047519831), 수동 실행 성공 |
| 배포 시각 | 2026-12-08 20:13:27 KST |
| 브랜치·커밋 | `main` / `3ed4b55356c0d0e94a2d1b8ef69c091502263066` |
| Worker 버전 | `0f96f220-8604-42c2-934b-1f8483cf3ec7` |
| MCP 주소 | `https://cosmetics-ad-review-staging.cosmetics-ad-checker.workers.dev/mcp` |
| 배포 전 검사 | 타입 검사, 제품 테스트 109개, 메타데이터 테스트 14개, 로컬·staging·production의 배포 없는 빌드 통과 |
| 배포 토큰 | `github-cosmetics-staging-deploy`: staging Worker만 Individual Worker Editor, 90일, 발급 화면 기준 만료일 2027-03-08 |

GitHub staging Environment의 계정 변수와 배포·MCP·업로드 secret을 등록하고 위 실행으로 실제 배포를 확인했습니다. 토큰 값은 기록하지 않습니다. 만료 전 Cloudflare에서 새 토큰을 발급하고 GitHub staging의 `CLOUDFLARE_API_TOKEN`을 교체해야 이후 배포를 계속할 수 있습니다.

재배포한 서버에서 다음을 확인했습니다.

- MCP `initialize`, 초기화 완료 알림, `tools/list`, `echo` 원문 보존, 잘못된 입력의 `isError`, 인증 누락·잘못된 키의 거부를 통과했습니다.
- 작은 합성 PDF 업로드와 원본 바이트 조회, `Cache-Control: no-store`, 신청 토큰과 파일 소속 검사를 통과했습니다. 검사에 사용한 임시 PDF는 정상 보관 기간을 따릅니다.
- 빌더 편집기의 채팅 출력 카드에서 `echo-CD-48047519831`을 포함한 입력을 실행해 에이전트·최종 출력의 원문 일치를 확인했습니다. 같은 실행의 `tool_start`·`tool_end` 로그와 `is_error: false`도 확인했습니다. [재현 절차](../builder/README.md#재배포-후-연결-확인)를 참고하세요.

B의 PDF 페이지 추출 PR #19는 배포 대상 커밋에 포함되어 있고 Actions의 제품 테스트에서 검사했습니다. 원격 공개 도구는 여전히 `echo` 하나이며, 이번 원격 검사는 PDF 저장·조회까지입니다. PDF 추출의 원격 호출·OCR·광고 주장 대조를 검증한 것은 아닙니다.

이전 로컬 최초 배포 버전은 `a591f5e9-b0af-4450-9513-404ef5cbbcfe`입니다. 당시 검증은 MCP PR #16까지의 runtime과 staging 설정을 대상으로 했으며, 현재 Actions 배포 기록과 구분합니다.

남은 작업과 검증 범위는 다음과 같습니다.

- 7일 보관 설정과 매시간 Cron 등록은 확인했습니다. 실제 7일 경과와 예약 정리 실행, 최대 크기·동시 요청·대량 정리 성능은 아직 관찰하지 않았습니다.
- 빌더의 필수 입력 오류 표시, 신청 항목·첨부·실제 광고 검토 도구 연결은 후속 작업입니다.
- GitHub staging·production Environment와 브랜치별 제한은 설정했습니다. 실서버 Worker·R2 버킷·전용 자격 증명과 production용 빌더는 아직 준비하지 않았습니다. production 브랜치에는 최초 기준 코드만 있으며, 제출 준비 후 main의 검증된 변경을 릴리스 PR로 반영합니다.

## 공식 참고

- [Wrangler 환경과 바인딩 분리](https://developers.cloudflare.com/workers/wrangler/environments/)
- [Worker secret 설정](https://developers.cloudflare.com/workers/configuration/secrets/)
- [GitHub Actions 배포 인증](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [R2 시작하기](https://developers.cloudflare.com/r2/get-started/)


### 별도 HTTP 파일 업로드 시험 설정

`MCP_FILE_UPLOAD_PROBE`는 파일 확장의 out-of-band 업로드 지원을 확인하는 임시 시험 플래그입니다. 기본 동작은 꺼짐이며 production에는 설정하지 않습니다. 시험할 때만 staging에서 이 값과 `MCP_CAPABILITY_DIAGNOSTICS`를 켜고, 기존 `MCP_FILE_EXTENSION_PROBE`는 끕니다. 현재 저장소에서는 세 플래그를 모두 `false`로 되돌렸습니다. 종료 후 플래그를 끈 커밋을 실제 staging에 다시 배포하고 빌더 리소스·테스트 Agent를 echo로 복원합니다.

별도 자격 증명이나 버킷은 추가하지 않습니다. 같은 Worker의 보호된 PUT 경로에 지정 합성 파일만 보내며, R2의 `mcp-upload-probe/` 아래에는 원본 대신 짧은 수신 확인 기록만 남깁니다. 기존 시간별 정리 작업이 만료 기록도 삭제합니다. [프로토콜·토큰·결과 규약](../src/mcp/README.md#별도-http-업로드-시험)을 참고하세요.

종료 배포 [#48090707127](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48090707127)(`9b6320e`)에서 세 플래그가 모두 꺼진 staging과 echo 복원을 확인했습니다. [직접 호출과 빌더 호출을 구분한 실측 결과](../builder/partner-setup.md#별도-http-업로드-확장-실측)를 참고하세요.


## 채팅 내부 MCP Apps 화면 시험

`MCP_APPS_UI_PROBE`는 빌더가 채팅 내부 HTML 리소스를 표시하는지 확인하는 임시 플래그입니다. 기본값은 꺼짐이며 production에는 설정하지 않습니다. staging 시험 중에는 이 값과 `MCP_CAPABILITY_DIAGNOSTICS`만 켜고 파일 전송 시험 두 플래그는 끕니다. 별도 업로드 화면이 아닌 채팅 안의 파일 선택 UI를 시험하며, 파일 업로드는 구현하지 않습니다.

`mcp_apps_ui_probe`의 고정 단계(`tool_called`, `resource_read`)만 관찰합니다. 직접 원격 리소스 조회와 빌더의 조회를 시간대로 구분하고, 실제 채팅에 화면이 나타나는지 확인합니다. 종료 후 모든 시험 플래그를 끈 커밋을 staging에 다시 배포하고 빌더의 리소스·테스트 Agent를 echo로 복원합니다.

2026-12-09 `82e5163`의 [시험 배포 #48094389039](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48094389039)에서 직접 리소스 제공은 성공했지만, 빌더 Playground는 도구 호출 후 UI 리소스를 조회하거나 표시하지 않았습니다. `6e3e8a3`의 [종료 배포 #48095132428](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48095132428)로 네 플래그를 모두 껐고 원격·빌더 echo 실행 복원을 확인했습니다. 자세한 범위는 [실측 기록](../builder/partner-setup.md#채팅-내부-mcp-apps-선택창-실측)에 남겼습니다.


## 이미지 원본 전달 시험 종료

2026-12-09 `6171de9`의 [시험 배포 #48100633837](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48100633837)에서 기존 inline 파일 플래그로 PNG 전용 도구를 추가했습니다. 직접 수신은 245 bytes 원본 일치였지만 실제 빌더 채팅은 이미지를 해석하면서도 MCP에 원본·주소를 전달하지 않았습니다. `1b5deae`의 [종료 배포 #48101626362](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48101626362)로 네 플래그를 모두 껐고 원격·빌더 echo 실행과 기존 설정 복원을 확인했습니다. [실측 기록](../builder/partner-setup.md#이미지-원본-전달-실측)을 참고합니다.
