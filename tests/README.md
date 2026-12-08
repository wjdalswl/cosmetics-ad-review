# GitHub 자동화 테스트

이 디렉터리는 GitHub 메타데이터 자동화의 Node.js 테스트를 관리합니다. Node.js 22에서 다음 명령을 실행합니다.

```bash
node --test tests/metadata.test.cjs
```

제품 테스트는 `src/test/java/`에 JUnit으로 작성하고 `./gradlew test` 또는 `./gradlew build`로 실행합니다.

- A: 광고 OCR 숫자·각주, 주장 추출, 규칙 탐지·오탐, 기능성 문맥, 수정안 재검사.
- B: 문서·표 추출, 검색 정확도, 제품·수치·단위·조건 대조, 원문·페이지 정확성.
- 공동: 요청·응답 호환성과 MCP 연결.

광고 판단 성능평가 데이터는 [evals/dev/](../evals/dev/)와 [evals/holdout/](../evals/holdout/)로 구분합니다. 테스트 통과와 제품 성능평가 결과를 구분해 기록합니다.
