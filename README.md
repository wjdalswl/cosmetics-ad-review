# Cosmetics Ad Review

Be My Agent 빌더와 MCP 서버를 연결하는 화장품 광고 검토 프로젝트입니다. 기존 구현을 옮기지 않고 새로 시작합니다. 현재는 협업 구조와 공통 입출력 초안을 준비한 단계이며, 광고 검사·OCR·검색·증빙 검증 기능은 각 담당자가 구현합니다.

## 담당

| 담당 | 개발 범위 | 폴더 |
| --- | --- | --- |
| A · 민지 · @wjdalswl | 광고 OCR, 주장 추출, 규칙 검사, 수정·재검사, 빌더 연결, MCP 통합·Cloudflare 배포 | `src/ad-review/`, `src/mcp/`, `builder/` |
| B · 선의 · @sunnny619 | 규정·보고서 처리, 청킹·임베딩·검색, 증빙 추출·대조 | `src/retrieval/`, `src/evidence/` |
| 공동 | 요청·응답 계약, 공통 OCR 연결, 통합 테스트·평가 | `src/shared/`, `tests/`, `evals/` |

사용자 화면은 Be My Agent 빌더를 사용합니다. 별도 웹 애플리케이션은 현재 범위에 포함하지 않습니다. 빌더의 입력·첨부 지원 범위는 실제 연결 단계에서 확인합니다.

## 바로 시작하기

```bash
git clone https://github.com/wjdalswl/cosmetics-ad-review.git
cd cosmetics-ad-review
```

1. [공통 계약 초안](docs/api-contract.md)과 자기 담당 폴더의 README를 확인합니다.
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
- [B 작업 시작 안내](docs/b-handoff.md)
- [리뷰 기준](docs/code-review-standards.md)

API 키, 실제 신청자 정보, 비공개 보고서, 업로드 파일과 생성된 벡터 인덱스는 커밋하지 않습니다. 공개 가능한 합성 예시와 재현 가능한 코드를 관리합니다.

## 현재 실행할 수 있는 검사

Node.js 22에서 추가 패키지 설치 없이 GitHub 메타데이터 자동화를 검사할 수 있습니다.

```bash
node --test tests/metadata.test.cjs
```

CI는 이 검사와 PR 브랜치 이름을 확인합니다. 제품 기능의 실행·타입 검사·빌드 명령은 실제 구현 및 의존성을 추가할 때 정의합니다.
