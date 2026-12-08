# A 광고 이미지 OCR

이미지 바이트를 Google Cloud Vision의 `DOCUMENT_TEXT_DETECTION`으로 보내고, 반환된 문구를 사용자 확인 단계에 연결합니다. 빌더 작업과 별도로 실행할 수 있는 `POST /api/ad-image/ocr` API와 신청에 결과를 추가하는 A 내부 함수를 제공합니다. B API·기존 Worker·빌더 파일은 변경하지 않습니다.

**코드의 실제 OCR 호출 경로와 실행 검증을 구분합니다.** 자동 테스트는 Google HTTP 응답을 모의 처리합니다. Google 계정·API 키 설정 전에는 실제 Google 인식 품질을 확인할 수 없습니다. [공식 광고 시안의 로컬 OCR 시험](../evals/dev/ad-image-ocr/README.md)은 Apple Vision·Tesseract 결과이며 Google 성능을 대신하지 않습니다.

## 실제 이미지 요청

`wrangler.ad-ocr.jsonc`의 별도 Worker가 원본 PNG·JPEG 바이트를 받습니다. 파일을 보관하거나 B에 요청하지 않으며, 응답의 모든 구간은 `confirmation.status: unconfirmed`입니다. 호출자는 원본 이미지와 결과를 연결해 사용자에게 확인받아야 합니다.

1. [Google Cloud 설정](https://docs.cloud.google.com/vision/docs/setup)에 따라 프로젝트·결제 설정을 준비하고 Cloud Vision API를 활성화합니다. 서버용 API 키를 만들고 사용 가능한 API를 Cloud Vision API로 제한합니다.
2. 이 작업 폴더의 Git 제외 파일 `.dev.vars`에 아래 두 값을 설정합니다. 키를 채팅·Git·브라우저 코드에 넣지 않습니다. `AD_OCR_API_KEY`는 이 API를 호출하는 서버의 별도 인증 키로 32자 이상이어야 합니다.
3. Node 22에서 `npm run dev:ad-ocr`를 실행합니다. 이 명령은 로컬 실행이며 배포하지 않습니다.

```dotenv
AD_OCR_API_KEY=<32자 이상의 별도 호출 인증 키>
GOOGLE_CLOUD_VISION_API_KEY=<Cloud Vision API 키>
```

```sh
curl --fail-with-body http://localhost:8787/api/ad-image/ocr \
  -H 'Authorization: Bearer <AD_OCR_API_KEY 값>' \
  -H 'Content-Type: image/png' \
  --data-binary @/path/to/advertisement.png
```

기존 업로드 API와 달리 multipart가 아닌 이미지 원본 본문입니다. 서버는 요청을 인증하고 5 MiB 제한 안에서 읽은 뒤 Google에 이미지 내용을 전송합니다. 공급자 키는 Google 요청 헤더에만 사용하며 리다이렉트를 따르거나 오류 원문을 반환하지 않습니다. 비밀 값과 원본은 로그에 남기지 않습니다. 로컬 예시의 포트는 Wrangler가 출력한 실제 주소를 따릅니다.

Google API는 [한국어를 지원](https://docs.cloud.google.com/vision/docs/languages)하고 문자·문단·위치·신뢰도 정보를 제공하므로 A의 원문 확인에 사용할 공급자로 선택했습니다. 특정 시안에서 다른 공급자보다 정확하다는 결론은 아닙니다. [일반 요금](https://cloud.google.com/vision/pricing)은 2026-12-09 확인 기준 월 첫 1,000단위 무료, 이후 5백만 단위까지 1,000단위당 USD 1.50입니다. 이미지별 OCR 요청이 과금 단위이며 무료 사용량과 별개로 결제 설정이 필요합니다. 자동 재시도는 하지 않습니다.

## 호출과 반영

1. 호출자는 현재 신청에 속한 광고 첨부의 원본 바이트를 읽습니다. 파일 접근 권한과 원본 일치 여부를 확인하고 같은 `file_id`의 원본을 교체하지 않아야 합니다.
2. `runAdImageOcr(review, input, provider, options)`가 신청·새 입력 ID·광고 첨부 연결, 업로드 완료 상태, MIME·바이트 크기·파일 시작 시그니처를 검사합니다. 원본 바이트의 복사본만 공급자에 전달합니다.
3. 응답의 크기·문구·위치를 검사하고 원문을 수정하지 않은 추출 결과를 반환합니다. 원문 공백, `12O` 같은 OCR 오독, 소수점·단위·백분율·각주도 그대로 유지합니다. 이미지 구간은 `page: 1`, 순서대로 `ocr-1`, `ocr-2` 등의 ID를 갖습니다. 자동 정렬·문장 합치기·본문과 각주 연결은 수행하지 않습니다.
4. 완료 후 **최신** `ReviewCase`를 다시 읽어 `appendAdImageOcrResult(latestReview, result)`로 추가합니다. OCR 대기 중 다른 입력을 수정한 이력이 보존됩니다. 신청·첨부의 용도·업로드 상태·MIME·크기 조건을 다시 검사하고 중복 입력 ID는 거부합니다. 같은 ID의 OCR 재실행 결과로 기존 입력을 덮어쓰지 않습니다.
5. `confirmInputSegments()`로 사용자가 확인한 문구를 반영하고 `getCurrentAnalysisInputs()`에서 확인된 구간만 사용합니다. 모든 OCR 구간은 처음에 **미확인** 상태입니다. 실패 구간도 사용자가 원본을 읽고 수동으로 문구를 확인할 수 있습니다.

반환한 객체는 저장 완료나 화면 반영을 뜻하지 않습니다. 저장 계층은 최신 상태 읽기·추가·저장을 원자적으로 처리해야 합니다. `source: mock/live`와 추출 상태도 호출 결과에 남아 있으므로 소비자는 이를 따로 유지해야 하며, `appendAdImageOcrResult()`가 반환하는 기존 공통 모델에 새 상태 필드를 추가하지 않습니다. 신청 전체 상태도 자동 변경하지 않습니다.

```mermaid
%%{init: {"htmlLabels": false, "flowchart": {"htmlLabels": false}}}%%
flowchart TD
  A["수신한 이미지 바이트<br/>광고 첨부·새 입력 ID"] --> B{"입력 검사 통과?"}
  B -->|아니요| X["실패 반환<br/>입력 추가 없음"]
  B -->|예| C["Google OCR 공급자 1회 호출<br/>자동 테스트는 모의 HTTP"]
  C --> D{"제한 시간 안에<br/>유효한 응답?"}
  D -->|아니요| X
  D -->|예| E["원문·위치와 추출 상태 반환<br/>전체 입력 스냅샷은 반환하지 않음"]
  E --> F["호출자가 최신 입력에 추가<br/>모든 구간 미확인"]
  F --> G["기존 문구 확인·버전 관리<br/>확인한 구간만 분석 후보"]
```

## 공급자 인터페이스

`google-vision-ocr.ts`의 `createGoogleVisionOcrProvider({ apiKey })`를 `runAdImageOcr()`에 전달하면 신청·첨부 연결 검사와 실제 OCR을 함께 실행합니다. 독립 HTTP API는 같은 실행 함수 `extractAdImageOcr()`를 사용합니다.

Google 응답의 문단별 문자·줄바꿈과 좌표를 아래 형식으로 바꿉니다. 응답에서 생략된 0 좌표를 지원하고, 원본 크기와 맞지 않는 페이지·잘못된 좌표·큰 응답은 거부합니다. 회전 때문에 페이지 크기가 원시 JPEG 크기와 달라진 경우도 거부하므로 EXIF 회전 처리 지원은 후속 작업입니다.

문단·단어·문자의 신뢰도 중 누락되거나 0.8 미만인 값이 있으면 원문을 보존하면서 해당 구간을 `error`로 표시합니다. 이 0.8은 **실제 Google 시안 검증 전의 보수적인 검토 필요 표시 기준**이며 정확도 80%나 분석 허용 기준이 아닙니다. 높은 신뢰도 구간도 모두 사용자 확인이 필요합니다.

`AdImageOcrProvider`는 `mode: 'mock' | 'live'`와 `recognize({ bytes, mime_type }, { signal })`을 구현합니다. OCR 서비스별 응답은 어댑터에서 아래 **A 전용** 형식으로 변환합니다. B 요청·응답 형식과 무관합니다.

```ts
const response: AdImageOcrResponse = {
  width: 1000,
  height: 500,
  blocks: [
    { text: '12O시간 보습', status: 'available', bounds: { x: 100, y: 50, width: 700, height: 100 } },
    { text: '', status: 'error', bounds: null },
  ],
};
```

- 크기는 유한한 양의 안전한 정수입니다. 좌표는 해당 이미지의 좌상단 기준 픽셀이며 이미지 영역 안에 있어야 합니다. 연결부가 이를 0~1로 변환합니다. 위치가 없으면 `null`이며 잘못된 좌표를 임의 보정하지 않습니다.
- 공급자는 이미지의 방향·회전을 원본을 표시할 좌표계와 일치시켜야 합니다. 단일 정지 이미지만 대상으로 하며 애니메이션·다중 프레임, 스캔 PDF는 후속 범위입니다.
- `available`은 공백만 있는 문자열을 허용하지 않습니다. `error`는 읽지 못한 구간이며 빈 문자열이나 불완전한 원문도 보존합니다. 공급자 오류·낮은 신뢰도를 정상 판독으로 바꾸지 말고 실제 공급자 도입 시 이 상태로 변환하는 기준을 검증해야 합니다.
- 기본 대기 시간은 30초이며 양의 정수 `timeoutMs`로 조절합니다. 취소·시간 초과 시 공급자에 중단 신호를 전달하고, 공급자가 신호를 무시해도 호출자는 실패를 받습니다. 늦은 응답은 자동 반영하지 않습니다. 외부 작업·과금 중단은 공급자의 취소 지원에 달려 있습니다.
- 공급자 예외 메시지·원문은 오류 반환이나 로그로 복사하지 않습니다. 연결부는 자체 로그를 남기지 않으며, 외부 호출은 Google 어댑터에서 수행합니다.

## 결과 구분

| 상태 | 뜻 | 입력 반영 |
| --- | --- | --- |
| `extracted` | 모든 반환 구간이 판독 가능 상태 | 모든 구간 미확인 |
| `partial` | 판독 가능 구간과 오류·낮은 신뢰도 구간이 함께 있음 | 모든 구간의 원문·위치 보존 |
| `unreadable` | 반환 구간 모두 오류·낮은 신뢰도 표시 | 반환 원문은 남기고 사람의 확인을 기다림 |
| `empty` | 구간 0개 | 빈 입력이며 분석 후보 없음 |
| `failed` | 입력 오류·공급자 호출 실패·응답 형식 오류·시간 초과·취소 | 추가할 입력 반환 없음 |

`extracted`는 이미지의 모든 글자를 빠짐없이 읽었다는 보장이 아닙니다. 공급자가 반환하지 않은 각주의 누락은 이 연결부만으로 탐지할 수 없습니다. 원본 대조와 사용자 확인이 필요합니다.

## 제한과 검증 범위

현재 A 연결부의 제한은 PNG·JPEG 각 **5 MiB 이하**, 이미지 메타데이터 **4천만 픽셀 이하**, 공급자 응답 **10 MiB 이하·1,000구간 이하**, 전체 원문 **UTF-16 기준 100,000자 이하**입니다. A의 명시적인 정책이며 B의 증빙 PDF 크기 제한을 변경하지 않습니다.

시그니처 검사는 [PNG의 시작 8바이트](https://www.w3.org/TR/png-3/#5PNG-file-signature)와 [JPEG의 시작 마커](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/main/src/jdmarker.c)를 확인하는 사전 검사입니다. Google 어댑터는 PNG IHDR·JPEG SOF 메타데이터로 픽셀 수를 먼저 제한하며, 실제 디코딩·손상 판별은 Google API가 수행합니다. 다중 프레임 처리는 지원 범위가 아닙니다. 이 연결부는 저장소를 읽지 않으므로 보관 기간·접근 권한은 바이트를 읽는 계층에서 확인합니다.

`tests/helpers/ad-image-ocr-fixture.ts`의 파일은 시그니처를 가진 합성 바이트이며 디코딩 가능한 광고 이미지가 아닙니다. 업로드 상태 역시 테스트 메타데이터입니다. `tests/ad-image-ocr.test.ts`는 입력·응답 검증과 오류·취소·늦은 응답 및 최신 상태 반영을 확인합니다.

`tests/ad-image-ocr-flow.test.ts`는 **모의 OCR → 사용자 확인 → 테스트에서 수동 준비한 두 주장 → 기존 HTTP 어댑터의 모의 fetch**를 연결합니다. 주장 하나마다 규정 검색 1회·증빙 검증 1회로 총 4회 요청하며, 기존 요청 5필드와 헤더를 확인합니다. 실제 B 서버로 전송하지 않습니다. OCR·확인 원문은 그대로 보존하되 B 요청의 앞뒤 공백 처리는 기존 계약 검증기의 `trim()`을 유지합니다.

Google 인증 설정 후 실제 시안 대조, 자동 주장 추출·여러 주장 실행기·폴링·재시도·저장·빌더 화면은 후속 작업입니다. B의 근거 응답 수집은 최종 광고 판정과 별개입니다.
