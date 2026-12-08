# 공통 요청 계약

[최신 요청 계약](../../../docs/api-contract.md)의 TypeScript 타입과 런타임 검증은 `types.ts`에서 관리합니다. 규정 검색은 `validateRegulationSearchRequest`, 증빙 검증은 `validateEvidenceVerificationRequest`를 사용합니다. 두 함수는 원본을 변경하지 않고 검증된 새 객체를 반환하며, 실패하면 `ContractValidationError`를 던집니다.

현재 계약 v0.3은 두 요청에 `claim_id`를 필수 UUID v4로 요구합니다. 아래 최신 예시는 같은 신청·주장에 대한 요청이므로 `request_id`는 두 요청에서 같고 `claim_id`도 두 요청에서 같습니다. 증빙 검증의 `evidence_file_ids`는 R2에 저장된 PDF 1~4개의 ID 배열입니다.

- `regulation-search-request.example.json`: 최신 규정 검색 요청
- `evidence-request.example.json`: 최신 증빙 검증 요청
- `evidence-request.v0.1.example.json`: 과거 평가 fixture와 비교하기 위한 보존본
- `evidence-response.example.json`: **과거 v0.1 응답 초안. 최신 응답 형식은 B 작성 대기**

예시는 모두 합성 데이터입니다. 이 폴더의 요청 검증은 필드·코드·ID 형식만 확인하며, 실제 파일 존재·신청 소속·접근 권한은 [파일 조회 서비스](../../../docs/evidence-storage.md)가 확인합니다. B의 평가 fixture는 아직 v0.1 계약을 사용하므로 응답 계약 합의 후 연결 시 매핑해야 합니다.

HTTP 증빙 검증의 신청별 토큰은 JSON이 아닌 `X-Evidence-Access-Token` 헤더로 전달합니다. 헤더 전달·수신 연결은 후속 구현이며 위 JSON 검증 함수의 범위에 포함되지 않습니다. B 서비스 인증과 파일 다운로드의 `Authorization` 헤더는 이 규약과 구분합니다.
