# 공통 요청·응답 예시

[공통 계약](../../../docs/api-contract.md)에 따른 합성 데이터입니다.

- [규정 검색 요청](regulation-search-request.example.json)
- [검색 성공](regulation-search-response.example.json)
- [검색 결과 없음](regulation-search-no-results-response.example.json)
- [증빙 검증 요청](evidence-request.example.json)
- [일부 근거 확인](evidence-response.example.json)
- [파일 조회 실패](evidence-read-error-response.example.json)
- [과거 v0.1 요청](evidence-request.v0.1.example.json)

두 요청 모두 `claim_id`와 `evidence_file_ids`(서로 다른 UUID v4 1~4개)가 필수입니다. 파일 접근은 [파일 조회 서비스](../../../docs/evidence-storage.md)가 확인합니다.

HTTP 증빙 검증의 신청별 토큰은 JSON이 아닌 `X-Evidence-Access-Token` 헤더로 전달합니다. 헤더 전달·수신 연결은 후속 구현이며 위 JSON 검증 함수의 범위에 포함되지 않습니다. B 서비스 인증과 파일 다운로드의 `Authorization` 헤더는 이 규약과 구분합니다.

A와 B는 `responses.ts`의 응답 타입과 파서를 공유합니다. B의 실제 증빙 응답은 반환 전에 신청·주장 ID, 파일 참조, 페이지와 배열 형식을 검증합니다. 화면 개발용 상태별 예시는 `src/ad-review/b-mock.ts`의 `createMockResponses`를 사용합니다.
