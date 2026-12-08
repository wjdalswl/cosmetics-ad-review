# 공통 Java 요청·응답 계약

공동 관리. Java 패키지: `io.github.cosmeticsadreview.shared.contracts`.

[API 계약 초안](../../../../../../../../docs/api-contract.md)을 구현할 Java DTO와 입력 검증 코드를 둘 위치입니다. 현재는 패키지 안내만 있으며 DTO·런타임 검증 스키마는 아직 없습니다. [합성 JSON 예시](../../../../../../../../docs/contracts/README.md)는 `docs/contracts/`에서 관리합니다.

A가 B의 내부 구현을 직접 참조하지 않고 공개된 계약에 의존하도록 구성합니다. 계약 변경은 문서·예시·DTO·호출부·테스트를 함께 검토합니다.
