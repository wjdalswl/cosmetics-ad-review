# B 작업 시작 안내

1. 저장소를 clone하고 `main`을 최신으로 맞춥니다.
2. `src/retrieval/README.md`, `src/evidence/README.md`, [공통 계약](api-contract.md)을 읽습니다.
3. 담당할 작업의 이슈를 생성합니다. 본문 `담당: B`를 사용하면 B 담당 계정을 지정할 수 있습니다.
4. 실제 이슈 번호를 사용해 `git switch -c '#12/b-document-parser'` 같은 브랜치를 만듭니다.
5. 추출 가능한 합성·공개 PDF부터 페이지를 보존해 추출하고, 출처가 있는 필드 및 부족한 정보를 반환하도록 구현합니다.
6. 자기 모듈 테스트와 요청·응답 예시를 포함해 PR을 올립니다.

현재 제품 런타임은 Cloudflare Workers·TypeScript입니다. A의 증빙 업로드·R2 저장·파일 조회는 [파일 연결 안내](evidence-storage.md)를 따릅니다. 두 요청의 `request_id`·`claim_id`와 각 `evidence_file_ids`는 UUID v4입니다. 같은 주장의 규정 검색·증빙 검증에는 동일한 `claim_id`를 사용하므로 B도 처리 과정에서 신청·주장 ID를 보존합니다.

HTTP 증빙 검증의 신청별 토큰은 `X-Evidence-Access-Token` 헤더로 전달받는 규약이며, 같은 신청의 PDF 1~4개에 공통으로 사용합니다. 같은 Worker에서는 신뢰할 수 있는 실행 문맥과 `readEvidenceFile`을 사용하고, 별도 서비스에서는 PDF 다운로드 HTTP 경로에 `Authorization: Bearer <access_token>`을 넣습니다. B 서비스 자체 인증과 파일 접근 권한은 구분합니다. 실제 B API 호출·헤더 수신 연결은 아직 구현하지 않았습니다.

새 요청은 공통 계약 v0.3을 사용하며 v0.2와 달리 `claim_id`가 필수입니다. 기존 개발용 평가 자료와 응답 예시는 v0.1 보존본이며, B 응답 형식을 확정하면서 연결 방식도 정해야 합니다. 광고 검사·실제 OCR·임베딩·검색·증빙 대조·MCP 도구 연결은 후속 구현입니다.
