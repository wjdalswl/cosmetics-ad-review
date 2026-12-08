# 공통 요청 계약

[최신 요청 계약](../../../docs/api-contract.md)의 TypeScript 타입과 런타임 검증은 `types.ts`에서 관리합니다. 규정 검색은 `validateRegulationSearchRequest`, 증빙 검증은 `validateEvidenceVerificationRequest`를 사용합니다. 두 함수는 원본을 변경하지 않고 검증된 새 객체를 반환하며, 실패하면 `ContractValidationError`를 던집니다.

- `regulation-search-request.example.json`: 최신 규정 검색 요청
- `evidence-request.example.json`: 최신 증빙 검증 요청
- `evidence-request.v0.1.example.json`: 과거 평가 fixture와 비교하기 위한 보존본
- `evidence-response.example.json`: **과거 v0.1 응답 초안. 최신 응답 형식은 B 작성 대기**

예시는 모두 합성 데이터입니다. 이 폴더의 요청 검증은 필드·코드·ID 형식만 확인하며, 실제 파일 존재·신청 소속·접근 권한은 [파일 조회 서비스](../../../docs/evidence-storage.md)가 확인합니다. B의 평가 fixture는 아직 v0.1 계약을 사용하므로 응답 계약 합의 후 연결 시 매핑해야 합니다.
