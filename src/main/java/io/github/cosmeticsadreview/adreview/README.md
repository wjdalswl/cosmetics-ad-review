# A · 광고 입력·검토·수정

담당: A. Java 패키지: `io.github.cosmeticsadreview.adreview`.

광고 이미지·PDF OCR, 추출 문구 확인, 광고 주장 분리, 규칙·문맥·기능성 검토, 필요한 증빙 지정, 수정·재검사를 구현합니다. B의 검색·증빙 결과와 합쳐 최종 의견서를 구성합니다.

보고서·법령의 OCR와 검색 구현은 B 담당입니다. A는 [공통 계약](../shared/contracts/README.md)을 사용합니다. 현재는 패키지 안내만 있으며 제품 기능은 아직 없습니다.

## 패키지 경계

- `controller`: HTTP 요청·응답 진입점을 둘 위치입니다.
- `service`: 기능 로직과 공개 서비스 인터페이스를 둘 위치입니다. MCP 도구도 이 서비스를 호출합니다.
- `dto`: 모듈 내부 요청·응답 DTO를 둘 위치입니다. A/B 공통 형식은 `shared/contracts`에서 관리합니다.

현재 각 레이어에는 `package-info.java`만 있으며 API·서비스·DTO 구현은 없습니다. 영속화 기술과 Repository 레이어는 필요가 확정된 뒤 추가합니다.
