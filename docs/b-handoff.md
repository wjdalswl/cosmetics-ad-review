# B 작업 시작 안내

1. 저장소를 clone하고 `main`을 최신으로 맞춥니다.
2. `src/retrieval/README.md`, `src/evidence/README.md`, [공통 계약](api-contract.md)을 읽습니다.
3. 담당할 작업의 이슈를 생성합니다. 본문 `담당: B`를 사용하면 B 담당 계정을 지정할 수 있습니다.
4. 실제 이슈 번호를 사용해 `git switch -c '#12/b-document-parser'` 같은 브랜치를 만듭니다.
5. 추출 가능한 합성·공개 PDF부터 페이지를 보존해 추출하고, 출처가 있는 필드 및 부족한 정보를 반환하도록 구현합니다.
6. 자기 모듈 테스트와 요청·응답 예시를 포함해 PR을 올립니다.

현재 제품 런타임은 Cloudflare Workers·TypeScript입니다. A의 증빙 업로드·R2 저장·파일 조회는 [파일 연결 안내](evidence-storage.md)를 따릅니다. `request_id`와 `evidence_file_ids`는 UUID v4이며, B는 같은 신청의 호출 문맥과 `readEvidenceFile`을 이용해 PDF 바이트를 읽습니다. 파일 UUID만으로 접근 권한을 판단하지 않습니다.

새 요청은 공통 계약 v0.2를 사용합니다. 기존 개발용 평가 자료와 응답 예시는 v0.1 보존본이며, B 응답 형식을 확정하면서 연결 방식도 정해야 합니다. 광고 검사·실제 OCR·임베딩·검색·증빙 대조·MCP 도구 연결은 후속 구현입니다.
