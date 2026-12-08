# 증빙 PDF 저장·조회

A가 PDF를 저장하고 파일 ID를 발급하면 B가 해당 신청의 PDF를 읽을 수 있도록 하는 기반입니다. Cloudflare Workers와 비공개 R2 버킷을 사용합니다. PDF 내용 추출·OCR·광고 대조는 B 담당이며 여기서는 수행하지 않습니다.

## 업로드

`POST /api/evidence`에 `multipart/form-data`의 `files` 필드를 반복해 PDF 1~4개를 보냅니다. A의 서버 또는 신뢰할 수 있는 빌더 실행 환경에서 `Authorization: Bearer <UPLOAD_API_KEY>`를 넣습니다. 공용 업로드 키는 32자 이상으로 설정하고 브라우저 번들·모델 프롬프트에 노출하지 않습니다.

서버가 신청 UUID v4와 파일별 UUID v4를 생성하고 아래 형태로 반환합니다. 예시 값은 합성이며 실제 접근 토큰을 공유하지 않습니다.

```json
{
  "request_id": "550e8400-e29b-41d4-a716-446655440000",
  "evidence_file_ids": ["f73e832d-6e71-4a92-8c9e-1f97d59b83a0"],
  "files": [
    {
      "file_id": "f73e832d-6e71-4a92-8c9e-1f97d59b83a0",
      "name": "시험보고서.pdf",
      "size_bytes": 1024
    }
  ],
  "expires_at": "2026-12-15T08:00:00.000Z",
  "access_token": "<신청별 비밀 접근 토큰>"
}
```

이 업로드 묶음의 `request_id`를 신청 접수 ID로 사용합니다. 같은 신청의 규정 검색·증빙 검증·재검사에 이 ID를 재사용합니다. 별도 접수 저장 기능을 추가할 때도 이 ID에 신청 내용을 연결해야 합니다. 추가 업로드·파일 교체 API는 아직 없으며 새 업로드는 새 신청 ID를 만듭니다.

같은 업로드 묶음의 PDF 1~4개는 하나의 `access_token`을 공유합니다. 광고 주장별 `claim_id`는 A가 주장 추출 시 별도로 발급해 [검토 요청](api-contract.md)에 넣으며 파일 업로드에서 발급하지 않습니다.

현재 제한은 파일당 10 MiB, 전체 HTTP 요청 42 MiB입니다. 파일 수·빈 파일·지원 형식·PDF 헤더를 검사합니다. PDF 헤더 확인은 파일 파싱 성공·내용 진위·시험 유효성을 보증하지 않습니다. 손상 여부와 추출 실패는 B가 실제 PDF를 처리할 때 확인합니다.

## 저장 위치와 완료 시점

```text
R2 비공개 버킷
└── evidence/{request_id}/
    ├── {file_id}.pdf
    ├── {file_id}.pdf
    └── manifest.json
```

원래 파일명은 표시용 정보로만 보존하고 저장 키는 서버가 UUID로 만듭니다. PDF를 모두 저장한 뒤 파일 목록·신청 연결·만료 정보·토큰의 SHA-256 해시를 manifest에 기록합니다. 접근 토큰은 무작위 32바이트(64자리 hex)이며 원문은 저장하지 않습니다. 성공 응답은 저장이 끝난 뒤 반환합니다. 중간 실패 시 이미 저장한 파일을 정리하고 성공한 신청처럼 반환하지 않습니다.

manifest도 R2에 있으므로 별도 DB나 Worker 메모리만의 매핑에 의존하지 않습니다. 프로세스가 다시 시작되어도 같은 신청과 토큰으로 조회할 수 있습니다. 실제 파일 저장소이므로 ‘임시’는 메모리 저장이 아니라 아래 보관 정책을 뜻합니다.

## B가 읽는 방법

별도 서비스에서 PDF를 읽을 때는 `GET /api/evidence/{request_id}/{file_id}`에 **그 신청의** `Authorization: Bearer <access_token>`을 전달하면 PDF 바이트를 받습니다. 공통 Worker의 `env.EVIDENCE_BUCKET`을 별도 서비스에서 직접 사용하는 방식이 아닙니다. 업로드용 공용 키는 이 조회 토큰을 대신하지 않습니다. UUID를 안다는 사실만으로 파일에 접근할 수 없습니다.

A → B 증빙 검증 HTTP 요청에서는 같은 토큰을 `X-Evidence-Access-Token` 헤더로 전달하는 [규약](api-contract.md#증빙-검증-http-헤더)을 사용합니다. B는 이를 파일 조회에 사용하되 B 서비스 자체 인증과 구분합니다. B API의 호출·헤더 수신 연결은 후속 구현이며, 이미 구현된 위 PDF 다운로드의 `Authorization` 헤더는 그대로 유지합니다.

같은 Worker 안에서는 [공통 함수](../src/shared/storage/evidence.ts)를 호출합니다. 아래 코드는 `src/evidence/` 내부를 기준으로 한 연결 예시입니다. `bucket`은 `env.EVIDENCE_BUCKET`이며, `invocationContext`는 A가 보관한 토큰 또는 B가 수신한 헤더 값을 전달하는 서버 내부 실행 문맥입니다.

```ts
import { validateEvidenceVerificationRequest } from '../shared/contracts/types';
import { readEvidenceFile } from '../shared/storage/evidence';

const request = validateEvidenceVerificationRequest(input);
const context = {
  requestId: request.request_id,
  accessToken: invocationContext.evidenceAccessToken,
};

for (const fileId of request.evidence_file_ids) {
  const pdfBytes = await readEvidenceFile(bucket, fileId, context);
  // B의 PDF 추출기에 pdfBytes와 request_id/file_id를 전달하고 claim_id를 보존한다.
}
```

함수는 신청별 토큰·파일 소속·만료 여부를 확인한 뒤 `ArrayBuffer`를 반환합니다. 현재 시간 인자는 테스트에서 만료 경계를 확인할 때만 바꿉니다. 토큰은 [A → B 요청 JSON](api-contract.md)에 넣지 않고 서버 호출 문맥으로 전달합니다. 파일 없음·접근 거부·만료·저장소 오류를 증빙 부족이나 검증 성공으로 바꾸지 않습니다.

## 보관과 삭제

기본 보관 기간은 7일이며 `EVIDENCE_RETENTION_DAYS`로 1~30일 범위에서 설정합니다. 업로드할 때 계산한 동일한 만료 시각을 manifest 본문과 각 PDF·manifest의 R2 메타데이터에 기록합니다. 설정을 나중에 바꾸더라도 이미 접수한 파일의 만료 시각은 바뀌지 않습니다.

- **조회:** 만료 시각부터 접근을 차단합니다. 삭제 전에는 `410`, 정리 후 신청 또는 파일이 없으면 `404`를 반환합니다.
- **물리 삭제:** Worker의 Cron Trigger(`0 * * * *`, 매시간 정각)가 저장된 만료 시각을 확인해 만료된 PDF와 manifest를 삭제합니다. 정상 실행 시 만료 후 다음 정리 작업에서 삭제되므로 조회 차단과 물리 삭제가 정확히 같은 순간에 일어나지는 않습니다.
- **실패 처리:** 업로드 중 실패해 manifest 없이 남은 PDF도 자체 만료 정보로 정리합니다. 삭제 실패는 기록하고 남은 객체는 다음 정리 작업에서 다시 시도합니다. 만료 정보가 없거나 잘못된 객체는 임의로 삭제하지 않습니다.

조회와 삭제가 같은 만료 시각을 사용하므로 별도 30일 lifecycle 정책은 필요하지 않습니다. 이 정책은 새 업로드부터 적용되며, 만료 메타데이터가 없는 과거 객체가 있다면 별도 이관·정리가 필요합니다. 현재 운영 배포 전이므로 이관 대상은 없습니다.

Cron 설정은 [wrangler.jsonc](../wrangler.jsonc)에 포함되어 있습니다. Worker를 배포하면 함께 등록되며, 원격 버킷에 대한 실제 실행은 배포 후 시작됩니다. 배포 단계에서 R2 바인딩·Cron 등록 및 실행 결과를 확인해야 합니다. 로컬·모의 저장소 검증과 실제 R2 배포·빌더 연결 검증은 구분합니다.

설정 근거: [Cloudflare R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [Workers Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
