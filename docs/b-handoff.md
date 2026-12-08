# B 작업 시작 안내

1. 저장소를 clone하고 `main`을 최신으로 맞춥니다. JDK 21을 준비하고 `./gradlew build`로 기본 빌드·테스트를 확인합니다.
2. [retrieval](../src/main/java/io/github/cosmeticsadreview/retrieval/README.md), [evidence](../src/main/java/io/github/cosmeticsadreview/evidence/README.md), [공통 계약](api-contract.md)과 [JSON 예시](contracts/README.md)를 읽습니다.
3. 담당할 작업의 이슈를 생성합니다. 본문 `담당: B`를 사용하면 B 담당 계정을 지정할 수 있습니다.
4. 실제 이슈 번호를 사용해 `git switch -c '#12/b-document-parser'` 같은 브랜치를 만듭니다.
5. `io.github.cosmeticsadreview.retrieval` 또는 `.evidence`의 `controller/service/dto`에 역할을 나누어 구현합니다. 공통 요청·응답 DTO는 `shared/contracts`에 둡니다. 추출 가능한 합성·공개 PDF부터 페이지를 보존해 추출하고, 출처가 있는 필드 및 부족한 정보를 반환합니다.
6. `src/test/java/`에 JUnit 테스트를 작성하고 `./gradlew build`로 검증합니다. 요청·응답 변경 시 계약 문서와 JSON 예시를 함께 갱신해 PR을 올립니다.

현재는 Spring Boot 기본 실행 구조와 패키지 안내가 있으며, OCR·임베딩·검색·증빙 대조 기능은 아직 없습니다. 문서 업로드 API·저장소·작업 완료 조회 방식은 A와 함께 결정해야 합니다. `document_ids`는 서버가 발급하고 해당 신청에서 접근 가능한 자료만 가리켜야 합니다. MCP 도구 등록·인증은 후속 구현이며 JVM 배포 대상은 미정입니다.
