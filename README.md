# Cosmetics Ad Review

Be My Agent 빌더와 MCP 서버를 연결하는 화장품 광고 검토 프로젝트입니다. Java 21·Spring Boot 4.2.0·Gradle Wrapper 9.9.3을 사용합니다. 현재는 Spring Boot 기본 실행 구조와 협업·계약 초안을 준비한 단계입니다. 광고 검사·OCR·검색·증빙 검증, MCP 도구 등록·인증과 빌더 연결은 아직 구현하지 않았습니다.

## 담당과 구조

Java 기본 패키지는 `io.github.cosmeticsadreview`이며 아래 제품 패키지는 `src/main/java/io/github/cosmeticsadreview/` 아래에 있습니다.

| 담당 | 개발 범위 | 패키지·경로 |
| --- | --- | --- |
| A | 광고 OCR, 주장 추출, 규칙 검사, 수정·재검사, 빌더 연결, MCP 통합·배포 | [adreview](src/main/java/io/github/cosmeticsadreview/adreview/), [mcp](src/main/java/io/github/cosmeticsadreview/mcp/), [builder/](builder/) |
| B | 규정·보고서 처리, 청킹·임베딩·검색, 증빙 추출·대조 | [retrieval](src/main/java/io/github/cosmeticsadreview/retrieval/), [evidence](src/main/java/io/github/cosmeticsadreview/evidence/) |
| 공동 | Java DTO·공통 OCR 연결, 요청·응답 예시, 통합 테스트·평가 | [shared/contracts](src/main/java/io/github/cosmeticsadreview/shared/contracts/), [shared/ocr](src/main/java/io/github/cosmeticsadreview/shared/ocr/), [docs/contracts/](docs/contracts/), `src/test/java/`, [evals/](evals/) |

### 저장소 구조

```text
cosmetics-ad-review/
├── .agents/skills/                  # 이슈·커밋/PR·리뷰 스킬
├── .github/
│   ├── workflows/                  # CI·메타데이터 자동화
│   ├── scripts/                    # GitHub 메타데이터 처리
│   ├── ISSUE_TEMPLATE/             # 이슈 양식
│   ├── pull_request_template.md
│   └── labels.json
├── builder/                        # 빌더 설정·연결 안내
├── docs/                           # 계약·협업·리뷰·호환성 안내
│   └── contracts/                  # 합성 요청·응답 JSON 예시
├── evals/
│   ├── dev/                        # 개발·튜닝용 평가 자료
│   └── holdout/                    # 최종 평가용 자료
├── src/
│   ├── main/
│   │   ├── java/io/github/cosmeticsadreview/
│   │   │   ├── CosmeticsAdReviewApplication.java
│   │   │   ├── adreview/            # A: 광고 검토·수정
│   │   │   │   ├── controller/
│   │   │   │   ├── service/
│   │   │   │   └── dto/
│   │   │   ├── retrieval/           # B: 근거 검색
│   │   │   │   ├── controller/
│   │   │   │   ├── service/
│   │   │   │   └── dto/
│   │   │   ├── evidence/            # B: 증빙 대조
│   │   │   │   ├── controller/
│   │   │   │   ├── service/
│   │   │   │   └── dto/
│   │   │   ├── mcp/                # MCP 도구 → Service 연결
│   │   │   └── shared/             # A/B 공통 계약·OCR
│   │   │       ├── contracts/
│   │   │       └── ocr/
│   │   └── resources/application.properties
│   └── test/java/io/github/cosmeticsadreview/
│       └── CosmeticsAdReviewApplicationTests.java
├── tests/metadata.test.cjs          # Node.js 자동화 테스트
├── gradle/wrapper/
│   ├── gradle-wrapper.jar
│   └── gradle-wrapper.properties
├── build.gradle
├── settings.gradle
├── gradlew
├── gradlew.bat
└── .env.example
```

기능별 `controller/service/dto`, `mcp`, `shared` 패키지의 `package-info.java`는 역할을 표시하는 자리 표시자이며 완성된 API·서비스·DTO가 아닙니다. 하나의 Spring Boot 애플리케이션에서 MCP 도구가 각 모듈의 Service를 호출하도록 구현합니다. 영속화 기술과 Repository 레이어는 후속 구현에서 결정합니다.

제품 테스트는 JUnit 기반으로 `src/test/java/`에 작성합니다. 루트 `tests/`의 Node.js 검사는 GitHub 메타데이터 자동화 전용입니다.

사용자 화면은 Be My Agent 빌더를 사용합니다. 빌더의 입력·첨부 지원 범위는 실제 연결 단계에서 확인합니다. JVM 서버를 실행할 배포 대상은 아직 정하지 않았습니다.

## 바로 시작하기

JDK 21을 설치하고 `JAVA_HOME`이 해당 JDK를 가리키도록 설정합니다. Gradle은 저장소의 Wrapper를 사용합니다. 첫 실행에는 Gradle과 의존성을 내려받을 네트워크 연결이 필요합니다.

```bash
git clone https://github.com/wjdalswl/cosmetics-ad-review.git
cd cosmetics-ad-review
./gradlew bootRun
```

`bootRun`은 기본 Spring Boot 서버를 시작합니다. 제품 API와 MCP 도구는 아직 없습니다. 테스트를 포함한 빌드는 다음 명령으로 실행합니다.

```bash
./gradlew build
```

환경변수 이름은 [`.env.example`](.env.example)을 참고합니다. Spring Boot는 `.env` 파일을 자동으로 읽지 않습니다. 필요한 값은 실행 셸이나 IDE의 실행 환경변수로 설정합니다. 실제 키와 `.env` 파일은 커밋하지 않습니다.

1. [공통 계약 초안](docs/api-contract.md)과 자기 담당 패키지의 README를 확인합니다.
2. 이슈를 만들고 **실제 이슈 번호**로 브랜치를 생성합니다. 아래 `12`는 예시입니다.

```bash
git switch main
git pull --ff-only
git switch -c '#12/b-document-parser'
```

3. 한 기능 단위로 구현·테스트한 뒤 상대방에게 PR 검토를 요청합니다.

브랜치 이름은 `#이슈번호/a-기능명` 또는 `#이슈번호/b-기능명`입니다. `#`가 포함되므로 터미널에서는 이름을 따옴표로 감쌉니다. 이슈·PR 템플릿과 GitHub 설정은 기본 브랜치 `main`에서 공유합니다.

## GitHub 자동화 검사

Node.js 22에서 추가 패키지 설치 없이 메타데이터 자동화를 검사합니다. 제품 실행에는 Node.js를 사용하지 않습니다.

```bash
node --test tests/metadata.test.cjs
```

CI는 Gradle 빌드·테스트, GitHub 메타데이터 검사와 PR 브랜치 이름을 확인합니다.

## 안내

- [협업 규칙](CONTRIBUTING.md)
- [이슈·PR·라벨 규칙](docs/workflow.md)
- [공통 입출력](docs/api-contract.md)
- [B 작업 시작 안내](docs/b-handoff.md)
- [리뷰 기준](docs/code-review-standards.md)
- [Spring·Gradle 호환성 안내](docs/spring-compatibility.md)

API 키, 실제 신청자 정보, 비공개 보고서, 업로드 파일과 생성된 벡터 인덱스는 커밋하지 않습니다. 공개 가능한 합성 예시와 재현 가능한 코드를 관리합니다.
