# Cosmetics Ad Review

Be My Agent 빌더와 MCP 서버를 연결하는 화장품 광고 검토 프로젝트입니다. Cloudflare Workers·TypeScript를 사용하며 기존 개인 테스트 코드를 이식하지 않고 새로 개발합니다. 현재는 증빙 PDF 업로드·R2 저장·신청별 파일 조회·보관 만료 후 자동 삭제, PDF 페이지별 텍스트 레이어 추출과 MCP 테스트 도구 `echo`를 구현했습니다. GitHub Actions의 staging 수동 배포와 빌더에서 `echo` 호출·결과 표시를 확인했습니다. 광고 검사·OCR·검색·증빙 대조와 실서버 배포는 후속 작업입니다.

## 담당

| 담당 | 개발 범위 | 폴더 |
| --- | --- | --- |
| A | 광고 OCR, 주장 추출, 규칙 검사, 수정·재검사, 빌더 연결, MCP 통합·Cloudflare 배포 | `src/ad-review/`, `src/mcp/`, `builder/` |
| B | 규정·보고서 처리, 청킹·임베딩·검색, 증빙 추출·대조 | `src/retrieval/`, `src/evidence/` |
| 공동 | 요청·응답 계약, 공통 OCR 연결, 통합 테스트·평가 | `src/shared/`, `tests/`, `evals/` |

사용자 화면은 Be My Agent 빌더를 사용합니다. 별도 웹 애플리케이션은 현재 범위에 포함하지 않습니다. 빌더의 텍스트 입력과 `echo` 결과 표시는 확인했으며, 신청 항목·첨부 지원 범위와 파일 전달은 후속 연결에서 확인합니다.

## 바로 시작하기

Node.js 22.12 이상(22 LTS)에서 실행합니다.

```bash
git clone https://github.com/wjdalswl/cosmetics-ad-review.git
cd cosmetics-ad-review
npm ci
cp .env.example .dev.vars
# .dev.vars의 UPLOAD_API_KEY와 MCP_API_KEY에 서로 다른 32자 이상의 임의 비밀 값 설정
npm run dev
```

로컬 개발은 Wrangler의 로컬 R2를 사용하며 실제 Cloudflare 저장소에 업로드하지 않습니다. `.dev.vars`는 Git에서 제외합니다. MCP는 로컬 `/mcp`에서 호출할 수 있으며, 테스트 서버의 원격 MCP 호출·PDF 저장/조회와 Actions 재배포 후 빌더 연결을 확인했습니다. 배포 커밋·Worker 버전·검증 범위는 [배포 기록](docs/cloudflare-deployment.md#현재-확인한-상태-2026-12-08)에 정리합니다. 실서버는 아직 배포하지 않았습니다. [MCP 로컬 호출 방법](src/mcp/README.md)을 참고하세요.

1. [공통 요청 계약](docs/api-contract.md), [증빙 저장·조회 안내](docs/evidence-storage.md)와 자기 담당 폴더의 README를 확인합니다.
2. 이슈를 만들고 **실제 이슈 번호**로 브랜치를 생성합니다. 아래 `12`는 예시입니다.

```bash
git switch main
git pull --ff-only
git switch -c '#12/b-document-parser'
```

3. 한 기능 단위로 구현·테스트한 뒤 상대방에게 PR 검토를 요청합니다.

브랜치 이름은 `#이슈번호/a-기능명` 또는 `#이슈번호/b-기능명`입니다. `#`가 포함되므로 터미널에서는 이름을 따옴표로 감쌉니다. 이슈·PR 템플릿과 GitHub 설정은 기본 브랜치 `main`에서 공유합니다.

## 안내

- [협업 규칙](CONTRIBUTING.md)
- [이슈·PR·라벨 규칙](docs/workflow.md)
- [공통 입출력](docs/api-contract.md)
- [A 데이터 모델·예시 호출 흐름](docs/a-data-model.md)
- [MCP 연결·테스트 도구 사용법](src/mcp/README.md)
- [Cloudflare 환경 분리·수동 배포 절차](docs/cloudflare-deployment.md)
- [B 작업 시작 안내](docs/b-handoff.md)
- [리뷰 기준](docs/code-review-standards.md)

API 키, 실제 신청자 정보, 비공개 보고서, 업로드 파일과 생성된 벡터 인덱스는 커밋하지 않습니다. 공개 가능한 합성 예시와 재현 가능한 코드를 관리합니다.

## 현재 실행할 수 있는 검사

타입·계약·저장/조회·자동 삭제·PDF 페이지 추출·HTTP·MCP 테스트와 GitHub 메타데이터 검사, 배포 없는 Worker 빌드를 실행합니다.

```bash
npm run check
```

CI도 같은 검사와 PR 브랜치 이름을 확인합니다. `main`은 개발 통합, `production`은 운영 반영 브랜치이며, 두 환경 모두 Actions에서 수동 배포하도록 구성합니다. staging의 배포용 변수·secret 등록과 Actions 배포를 확인했습니다. production은 별도 자격 증명과 최초 배포 준비가 필요합니다. `npm test`는 로컬 Workers 런타임과 R2 바인딩에서 실행하며 원격 R2 자격 증명이 필요 없습니다. `npm run build`는 배포 없는 번들 검증입니다.
