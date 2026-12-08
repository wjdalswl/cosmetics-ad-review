# 테스트

A: 광고 OCR 숫자·각주, 주장 추출, 규칙 탐지·오탐, 기능성 문맥, 수정안 재검사.

B: 문서·표 추출, 검색 정확도, 제품·수치·단위·조건 대조, 원문·페이지 정확성.

공동: 요청·응답 호환성과 MCP 연결. GitHub 자동화 테스트와 제품 성능평가는 구분합니다.

Node.js 22.12 이상(22 LTS)에서 `npm ci` 후 `npm run check`로 타입·테스트·배포 없는 번들을 확인합니다.

- `npm test`: Workers 로컬 런타임과 R2 바인딩으로 요청 계약·증빙 저장/조회·자동 삭제·HTTP 경계를 검증합니다. 합성 데이터만 사용하며 실제 버킷에는 접근하지 않습니다.
- `npm run test:metadata`: GitHub 자동화 테스트입니다.
- `npm run build`: 로컬·staging·production 설정을 각각 `wrangler deploy --dry-run`으로 검증하며 실제 배포하지 않습니다.

`tests/evidence-extraction.test.ts`는 합성 보고서의 페이지별 한글 인용·표 수치와 단위, 빈 페이지와 스캔 페이지, R2 조회 실패·손상 파일과 정상 파일의 동시 처리를 검증합니다.
