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

`production` 브랜치는 최초에 현재 main에서 분기하지만, 브랜치 생성 자체가 서비스 완성이나 실서버 배포를 뜻하지 않습니다. 이 배포 설정 PR이 main에 머지된 뒤 production으로도 반영되어야 production 브랜치에서 해당 워크플로를 실행할 수 있습니다. 브랜치별 배포 규칙은 GitHub Environment가 제한하며, PR 리뷰 규칙과는 별개입니다.

## 먼저 할 일: 테스트 서버 한 번 배포하기

GitHub 배포 자동화를 연결하기 전에도 로컬 Wrangler로 배포할 수 있습니다. Node.js 22.12 이상을 사용합니다.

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

## 이후 할 일: GitHub Actions에서 환경을 선택해 배포하기

이 PR이 `main`에 머지된 뒤 Actions의 **Deploy Cloudflare Worker → Run workflow**에서 실행합니다.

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

**MCP·업로드 키는 환경마다 다른 값을 사용합니다.** 기존에 로컬에서 배포한 환경은 같은 키를 등록해 의도치 않은 키 교체를 피합니다. Cloudflare 배포 토큰은 공식 `Edit Cloudflare Workers` 템플릿을 기준으로 해당 계정에 범위를 제한해 만듭니다. 토큰은 채팅이나 Git에 붙여넣지 않고 GitHub secret에 직접 등록합니다. 워크플로는 임시 JSON 파일로 Worker secret을 전달하고 종료 시 제거합니다.

실서버 첫 배포 전에는 `cosmetics-ad-review-production-evidence` 버킷과 실서버용 키·배포 토큰을 준비합니다. **환경 설정 파일이나 GitHub Environment를 만든 것만으로 실서버가 실행되지는 않습니다.** 기능 준비 후 production을 선택해 최초 배포합니다.

## 원격 검증과 빌더 연결

[MCP 호출 예시](../src/mcp/README.md)의 주소를 해당 환경의 `/mcp` 주소로 바꾸고 그 환경의 키로 확인합니다.

- `initialize`와 `tools/list`가 성공하고 `echo`를 찾을 수 있어야 합니다.
- `tools/call`은 공백·줄바꿈을 포함한 원문을 그대로 반환해야 합니다.
- `text` 누락은 `result.isError: true`, 인증 누락·잘못된 키는 HTTP 401이어야 합니다.
- 합성 PDF 한 개를 업로드하고 신청별 토큰으로 조회해 원본 바이트가 일치하는지 확인합니다. 키·업로드 응답의 `access_token`은 로그에 남기지 않습니다.

작은 PDF 한 개의 성공은 최대 40MiB 업로드·동시 요청·대량 정리 성능 검증과 다릅니다. 실제 빌더의 인증 헤더·도구 호출·결과 표시는 [빌더 체크리스트](../builder/README.md)에서 별도로 확인합니다.

## 공모전 제출 버전 운영

공모전 제출 주소는 Cloudflare의 MCP 주소가 아니라 **빌더에 배포한 에이전트의 운영 엔드포인트**입니다. 제출용 빌더는 production에, 개발용 빌더는 staging에 연결합니다. 테스트 환경 배포만으로 작품 제출이 완료되지 않습니다.

[공식 공모전 규정](https://arena.aifactory.space/bemyagent)에 따라 제출 에이전트는 결과 발표일인 2026년 12월 21일까지 실행 가능하게 유지하고 수정하지 않습니다. 제출 버전을 고정한 뒤에는 production 수동 배포도 실행하지 않고, 추가 개발은 staging에서 확인합니다. 코드 자체가 대회 기간 배포를 자동 차단하지는 않습니다. 보완 요청 등 예외는 운영사무국 안내에 따릅니다.

증빙은 7일 후 만료되므로 오늘 올린 임시 파일 ID를 심사용 고정 입력으로 사용하지 않습니다. 심사 시 새 PDF를 업로드해 검토할 수 있어야 합니다.

## 현재 확인한 상태 (2026-12-08)

- staging MCP: `https://cosmetics-ad-review-staging.cosmetics-ad-checker.workers.dev/mcp`
- 초기 배포 버전: `a591f5e9-b0af-4450-9513-404ef5cbbcfe`. runtime은 MCP PR #16까지의 코드이며, 이 PR의 staging 설정으로 배포했습니다. 작업 중 main에 추가된 B의 PDF 추출 #19는 이 원격 검증 범위에 포함하지 않습니다.
- 원격 초기화·도구 목록·echo 원문 반환·입력 오류·인증 실패 확인을 통과했습니다.
- 작은 합성 PDF 업로드·원본 바이트 조회·신청 토큰 및 파일 소속 검사를 통과했습니다. 테스트 PDF 한 개는 정상 보관 기간에 따라 만료됩니다.
- 7일 보관 설정과 매시간 Cron 등록을 확인했습니다. 실제 7일 경과와 예약 정리 실행은 아직 관찰하지 않았습니다.
- GitHub `staging`·`production` Environment와 브랜치별 제한을 설정했습니다. 배포용 변수·secret 등록 및 Actions를 통한 실제 배포는 후속 작업입니다.
- 실서버 Worker·R2 버킷과 빌더 연결은 아직 준비하지 않았습니다. production 브랜치에는 최초 기준 코드만 있으며, 제출 준비 후 main의 검증된 변경을 PR로 반영합니다.

## 공식 참고

- [Wrangler 환경과 바인딩 분리](https://developers.cloudflare.com/workers/wrangler/environments/)
- [Worker secret 설정](https://developers.cloudflare.com/workers/configuration/secrets/)
- [GitHub Actions 배포 인증](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [R2 시작하기](https://developers.cloudflare.com/r2/get-started/)
