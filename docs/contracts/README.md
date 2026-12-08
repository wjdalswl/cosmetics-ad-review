# 요청·응답 JSON 예시

[A ↔ B 공통 계약 초안](../api-contract.md)의 합성 개발 예시입니다. 실제 보고서나 검증 결과가 아니며 실행 가능한 검증 스키마도 아닙니다.

- [증빙 대조 요청](evidence-request.example.json): A가 B에 전달할 주장·제품·확인 항목·문서 ID를 보여줍니다.
- [증빙 대조 응답](evidence-response.example.json): 자료가 없는 요청에 대한 `insufficient` 상태와 필요한 정보를 보여줍니다.

Java DTO와 검증 코드는 [shared/contracts](../../src/main/java/io/github/cosmeticsadreview/shared/contracts/)에 구현합니다. 계약 변경 시 문서·예시·DTO·양쪽 호출부·테스트를 함께 확인합니다.
