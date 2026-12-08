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

HTTP에서는 `GET /api/evidence/{request_id}/{file_id}`에 **그 신청의** `Authorization: Bearer <access_token>`을 전달하면 PDF 바이트를 받습니다. 업로드용 공용 키는 이 조회 토큰을 대신하지 않습니다. UUID를 안다는 사실만으로 파일에 접근할 수 없습니다.

같은 Worker 안에서는 [공통 함수](../src/shared/storage/evidence.ts)를 호출합니다. 아래 코드는 `src/evidence/` 내부를 기준으로 한 예시이며, `invocationContext`는 A가 서버 내부에서 보관·전달하는 실행 문맥입니다.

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
  // B의 PDF 추출기에 pdfBytes와 동일한 request_id/file_id를 전달한다.
}
```

함수는 신청별 토큰·파일 소속·만료 여부를 확인한 뒤 `ArrayBuffer`를 반환합니다. 현재 시간 인자는 테스트에서 만료 경계를 확인할 때만 바꿉니다. 토큰은 [A → B 요청 JSON](api-contract.md)에 넣지 않고 서버 호출 문맥으로 전달합니다. 파일 없음·접근 거부·만료·저장소 오류를 증빙 부족이나 검증 성공으로 바꾸지 않습니다.

## 보관과 삭제

개발 기본값은 7일이며 1~30일 범위에서 설정합니다. 운영 보관 기간은 아직 확정 정책이 아니므로 배포 전에 정해야 합니다. 보관 기간이 끝나면 조회 함수가 즉시 접근을 거부합니다.

물리 삭제를 위해 R2 버킷에 `evidence/` 접두사의 **생성 후 30일 삭제 lifecycle**을 별도로 설정해야 합니다. 이는 설정 가능한 최대 보관 기간을 덮는 정리용 정책입니다. 기본 7일의 조회 만료와 동일한 시점의 물리 삭제를 뜻하지 않으며, lifecycle 처리는 비동기입니다. 정리 정책은 R2 설정이며 소스 코드 추가만으로 원격 버킷에 적용되지 않습니다.

이 구현의 로컬·모의 저장소 테스트와 실제 R2 배포·연결 검증은 구분합니다. 실제 R2 자격 증명·버킷·삭제 정책 및 빌더 파일 첨부 연결은 배포 단계에서 확인해야 합니다.

설정 근거: [Cloudflare R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [R2 lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/).
