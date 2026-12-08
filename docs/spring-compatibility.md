# 기존 계획과 Spring 전환의 호환성

2026-12-08 기준으로 기존 「화장품 광고 문구 점검 에이전트 — 구현 계획」과 이후 합의한 A/B 분담을 대조했습니다. 이후 합의한 Java·Spring, 광고·보고서 OCR, B의 근거 검색·증빙 검증, 빌더 UI가 현재 기준입니다. 기존 계획의 법령 내용·개정일·서비스 요금은 이번 기술 호환성 검토 대상이 아닙니다.

## 유지하는 설계

- 규칙 검사 → 관련 근거 검색 → 증빙 대조 → 수정안 → 재검사 흐름을 유지합니다.
- A의 광고 분석과 B의 검색·증빙 검증을 기능별 Service로 나누고, HTTP Controller와 MCP 도구는 같은 Service에 위임합니다.
- 규칙·예시·근거에 공통 ID를 사용하고 원문 위치와 출처를 보존합니다.
- JSON 입출력, 개발용·미사용 평가용 데이터 분리, 오탐·누락·수정안 재검사 평가 원칙은 언어와 독립적으로 유지합니다.
- 사용자 화면은 Be My Agent 빌더입니다. 별도 웹 앱은 만들지 않습니다.

## 전환하거나 다시 확인할 항목

| 항목 | 기존 계획 | 현재 기준·남은 확인 |
| --- | --- | --- |
| 서버 실행·배포 | TypeScript와 Workers 진입점, Wrangler 배포 | Spring Boot JAR를 실행할 JVM 서버 또는 컨테이너 환경을 선택합니다. 기존 Workers 스크립트 배포 절차로 JAR를 바로 배포할 수는 없습니다. 배포 대상은 미정입니다. |
| MCP 연결 | 외부 MCP 도구 목록 조회·호출 | Spring에도 HTTP 기반 MCP 구현 경로가 있습니다. REST Controller만 만들어서는 MCP 연결이 완성되지 않습니다. 빌더의 전송 방식·인증·도구 스키마와 맞춰 초기화, 도구 조회, 실제 호출을 검증해야 합니다. |
| Workers AI | Worker 런타임에서 모델 호출 | 유지한다면 JVM에서 인증된 REST API로 호출합니다. 모델·벡터 차원·정규화·타임아웃·실패 시 응답을 정해야 합니다. 기존 `semantic_skipped` 같은 처리 상태를 없애지 않습니다. |
| 근거 검색 | 빌더 Knowledge가 규정 원문 검색 | 현재 주 경로는 B의 검색 API입니다. Knowledge를 병행하면 보조 역할과 데이터 갱신 기준을 정해 중복·상충 근거를 줄입니다. |
| 입력 | 문구 텍스트와 제품 정보, 이미지 처리는 확장 계획 | 현재 범위는 광고 이미지·PDF OCR(A), 규정·보고서 OCR(B)까지 포함합니다. 빌더의 첨부 전달, 파일 ID, 저장·처리 실패, 원문 위치와 사용자 교정 이력을 확인해야 합니다. |
| 제품 정보 미확인 | 빌더 지시문에서 일반 화장품으로 가정 | 현재 계약의 `unknown`을 보존합니다. 빈 기능성 배열만으로 일반 제품이라고 판정하지 않습니다. |
| 증빙 처리 | 필요한 자료 종류를 안내하는 체크리스트 | B는 실제 제출 자료와 주장을 대조합니다. 자료 목록 안내와 대조 결과를 구분하고, 광고 위험 등급·증빙 상태·처리 오류를 별도로 보존합니다. |
| JSON·Java DTO | snake_case JSON | Java 필드명과 무관하게 외부 필드명·enum 값·null 의미를 계약에 맞춥니다. DTO 구현 시 직렬화·역직렬화 테스트를 추가합니다. 이번 PR의 기존 JSON 예시 내용은 바꾸지 않습니다. |
| 규칙 데이터 | JSON과 JavaScript 정규식 | 검증된 데이터 형식은 재사용 가능하지만 Java 정규식의 Unicode·공백·반복 매칭·구간 계산을 예시로 확인해야 합니다. 이전 제품 코드를 이식하지 않습니다. |
| 도구 이름·제한 | 기존 5개 도구, 5,000자·1초·20KB 목표 | 원안의 도구는 호환 후보이며 새 검색·증빙 도구까지 포함한 계약은 미정입니다. OCR·파일 처리와 텍스트 검사의 시간·크기 목표를 분리해 측정합니다. |
| 테스트·실행 명령 | npm·TypeScript 스크립트 | 제품은 Gradle·JUnit, GitHub 메타데이터 자동화만 Node.js를 사용합니다. 골든셋 평가기는 후속 구현입니다. |

원안의 `POST /agent/v1/run`은 빌더 실행 API를 가리킵니다. Spring 서버에 같은 주소가 자동으로 생기는 것이 아닙니다. 원안의 “서버에서 외부 API를 실시간 호출하지 않는다”는 문장은 같은 계획의 Workers AI 호출과 맞지 않으므로 새 구조의 보장으로 사용하지 않습니다.

`rules.json`의 한 원천 원칙은 규칙과 파생 예시·근거 카드에 적용할 수 있습니다. 제출 보고서 원문·페이지·문서 청크까지 규칙 JSON으로 대체하지 않습니다. OCR/PDF 처리 라이브러리와 공급자는 아직 선정하지 않아 개별 SDK·파일 형식의 실행 호환성은 후속 검증 대상입니다.

## 이번 PR에서 확인하는 범위

- Java 21에서 Gradle 빌드·테스트와 Spring HTTP 서버 기동.
- A/B 기능 패키지와 `controller/service/dto` 구조, JSON 예시 원본 보존.
- Java 경로의 자동 라벨 판별과 기존 GitHub 메타데이터 처리.

실제 빌더 연결, MCP 초기화·도구 조회·호출, OCR·검색·보고서 분석, 외부 모델 호출과 운영 배포는 아직 구현·검증하지 않았습니다. 기본 서버의 기동 성공을 이 기능들의 호환성 검증 완료로 해석하지 않습니다. 공통 형식은 [API 계약](api-contract.md), 예시는 [contracts](contracts/)에서 관리합니다.

## 무료 배포 후보

배포 대상은 아직 선택하지 않았습니다. [Render 무료 Web Service](https://render.com/docs/free)에 [Docker로 Java 서버를 배포](https://render.com/docs/docker)하는 경로를 후보로 검토할 수 있습니다. 무료 인스턴스는 15분간 트래픽이 없으면 중지되고 다시 시작하는 데 약 1분이 걸리므로 빌더 호출 타임아웃과의 호환성 확인이 필요합니다. 업로드한 로컬 파일은 재시작 후 보존되지 않으므로 보고서 저장소로 사용하지 않습니다.

[Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)은 로컬 서버를 임시 URL로 노출하는 개발용 선택지입니다. 로컬 프로세스가 꺼지면 접속할 수 없고 SSE를 지원하지 않으므로 MCP 전송 방식 확인 없이 빌더 연결 수단으로 확정하지 않습니다. Cloudflare Containers는 유료 플랜 대상이므로 무료 후보에서 제외합니다.

## 확인한 공식 자료

- [Spring AI MCP Server Boot Starter](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-server-boot-starter-docs.html): Spring의 MCP 서버와 HTTP 전송 구현 경로. 적용할 라이브러리 버전과 인증 설정은 MCP 구현 시 확정합니다.
- [Cloudflare Workers 지원 언어](https://developers.cloudflare.com/workers/languages/): 기존 Workers 실행 환경을 확인했습니다.
- [Cloudflare Containers](https://developers.cloudflare.com/containers/): JVM 컨테이너 배포 후보로 검토할 수 있습니다. Workers 스크립트 배포와 구분하며 이번 PR에서 채택하거나 배포하지 않습니다.
- [Workers AI REST API](https://developers.cloudflare.com/workers-ai/get-started/rest-api/): Worker 바인딩 대신 서버 측 HTTP 호출을 구현할 수 있습니다.
