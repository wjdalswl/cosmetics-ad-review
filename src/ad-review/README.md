# A · 광고 입력·검토·수정

담당: A.

광고 이미지·PDF OCR, 추출 문구 확인, 광고 주장 분리, 규칙·문맥·기능성 검토, 필요한 증빙 지정, 수정·재검사를 구현합니다. B의 검색·증빙 결과와 합쳐 최종 의견서를 구성합니다.

보고서·법령의 OCR와 검색 구현은 B 담당입니다. A는 `../shared/contracts/`에 정의된 계약을 사용합니다.

현재는 [A 데이터 모델과 예시 호출 흐름](../../docs/a-data-model.md)을 구현했습니다. 기존 A↔B 요청·응답 형식, 상태 코드, 헤더와 B 구현은 유지합니다.

| 파일 | 역할 |
| --- | --- |
| `../shared/contracts/review-models.ts` | 신청·파일·광고 입력·주장·결과 타입과 ID·버전 연결 검증 |
| `review-fixture.ts` | 같은 신청에 연결된 합성 광고·파일·주장 예시 |
| `b-responses.ts` | 합의된 B 응답을 읽는 A 타입·검증 함수 |
| `b-client.ts`, `b-transport.ts` | 공통 호출 인터페이스, 실제 구현 주입·서버 전용 HTTP 어댑터 |
| `b-mock.ts` | 상태별 합성 응답·통신 실패 예시 |
| `review-flow.ts` | 확인 문구→기존 API 요청→화면용 결과 데이터 연결 |
| `input-state.ts` | 문구 확인·수정, 입력 버전 이력, 분석 대상과 재검토 필요 결과 구분 |
| `ad-image-ocr.ts` | 이미지 사전 검사·OCR 공급자 호출·추출 결과 검증과 미확인 입력 추가 |
| `google-vision-ocr.ts`, `image-metadata.ts` | 이미지 크기 검사·실제 Google OCR HTTP 호출·문구와 위치 변환 |
| `ocr-worker.ts` | 빌더와 별도로 실행하는 인증된 광고 이미지 OCR API |

[광고 입력 상태 관리 사용법](../../docs/a-input-state.md): 직접 입력·추출 문구를 확인하고, 수정 전 결과를 현재 문구의 결과로 사용하지 않도록 관리합니다. B 호출 전에도 입력 버전을 검사합니다.

[광고 이미지 OCR](../../docs/a-ad-image-ocr.md): PNG·JPEG 바이트를 Google Cloud Vision에 전달하고 원문·위치·낮은 신뢰도 구간을 미확인 입력으로 연결합니다. `npm run dev:ad-ocr`로 별도 API를 실행합니다. 실제 Google 호출에는 계정·API 키가 필요하며, [로컬 OCR 시안 시험](../../evals/dev/ad-image-ocr/README.md)과 Google의 인식 품질은 구분합니다.

Google 인증 설정 후 실제 시안 검증·주장 추출·판정·수정 엔진과 빌더/MCP 등록은 후속 작업입니다. 예시의 `source: mock`을 화면에서 표시하고, B의 근거 확인을 최종 광고 적합 판정으로 바꾸지 않습니다.
