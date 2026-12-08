# 화장품 광고자문 파트너 구성 기록

담당: A. 2026-12-08 빌더 화면에서 확인한 설정과 Playground 실행 결과입니다. 파트너 Agent는 아직 배포하지 않았으며 외부 MCP 도구를 연결하지 않았습니다. Session Workspace를 설정했지만 배포 API에서 원본 처리를 실행한 결과는 아직 없습니다. 광고 표현 검토를 돕는 보조 역할로 소개하고, 입력 정리만 수행한 상태를 정식 자문이나 광고 적합 판정으로 표시하지 않습니다.

## Agent와 접수 흐름

| 항목 | 확인한 값 |
| --- | --- |
| 이름 | [화장품 광고자문 파트너](https://builder.be-myagent.ai/agents/229e8630-f9c0-4305-8c5d-dcb9abd99acd/editor) |
| Agent ID | `229e8630-f9c0-4305-8c5d-dcb9abd99acd` |
| 슬러그 | `cosmetics-ad-review-partner` |
| 이전 기준 | 기존 접수 테스트 Agent의 프롬프트와 카드 연결 |
| 모델 선택값 | `claude-haiku-5-5` |
| 최대 반복 횟수 | 기본값 15 |
| 채팅 입력 | 텍스트·파일 첨부 켬 |
| 첨부 문서를 작업 공간 파일로 전달 | 켬 (`attachment_as_workspace_file`) |
| Session Workspace | Agent의 도구 포트에 연결 |
| 외부 MCP 도구 | 미연결 |
| 릴리즈 | [`0.1.0` 상세](https://builder.be-myagent.ai/agents/229e8630-f9c0-4305-8c5d-dcb9abd99acd/releases/2ce18b16-0754-4a0b-ab21-c60e76dd3443), `2ce18b16-0754-4a0b-ab21-c60e76dd3443` |
| 검수·배포 | 플랫폼 운영자 검수 중, 배포 미실행 |
| Marketplace | 미공개 |

기존 접수 프롬프트를 유지하고, 명시적인 `원본 파일 연결 테스트` 요청에만 적용할 작업 공간 검증 지시를 추가했습니다. 필수 항목이나 A → B 계약을 새로 정의하지 않았습니다. 기존 `echo` 연결 테스트 Agent와 접수 테스트 Agent도 유지합니다.

카드 연결은 다음과 같습니다.

- 프롬프트 템플릿 → Agent 지시문
- 채팅 입력 → Agent 입력
- Agent 응답 → 채팅 출력
- Session Workspace 도구 세트 → Agent 도구

2026-12-08 22:50 KST에 저장했으며, 릴리즈 생성 화면에서 저장본에 Session Workspace를 포함한 5개 카드가 있음을 확인했습니다. 추가 지시는 `원본 파일 연결 테스트`를 명시한 경우에만 `input/`의 PDF 원본을 `out/evidence-original.pdf`로 복사하고 실제 도구로 파일 크기·SHA-256을 계산하도록 합니다. 이 단계에서는 외부 전송을 하지 않도록 설정했습니다. 이는 설정 확인이며 원본 복사·해시 계산 성공 기록은 아닙니다.

2026-12-08 22:55 KST에 최소 자원(1 vCPU·2 GB, 1개)으로 릴리즈 `0.1.0`을 생성했습니다. 상세 화면에서 Session Workspace를 포함한 5개 구성·4개 연결과 `claude-haiku-5-5` 모델을 확인했습니다. 현재 상태는 **검수 중**, Marketplace는 **미공개**이며, “검수가 진행 중입니다. 승인되면 배포할 수 있습니다.” 안내와 비활성화된 배포 버튼을 확인했습니다. 생성과 검수 후 비공개 배포에 대한 사용자 승인은 완료됐으나, 플랫폼 운영자 검수 승인 전이므로 배포와 배포 API의 원본 파일 시험은 미실행입니다.

## Playground에서 확인한 결과

아래 시각은 2026-12-08 한국 표준시이며, 실행 시간은 빌더에 표시된 값입니다. 세 실행은 22:50 작업 공간 설정 추가 전의 접수 검증 기록입니다.

| 실행 | 합성 입력 | 관찰한 결과 | 확인 범위 |
| --- | --- | --- | --- |
| 21:34:10, 15.8초 | 제품명 `테스트 보습크림`, 광고 `120시간 보습`, 기능성 해당 없음 | 입력 정보를 정리하고 검토는 아직 수행하지 않았다고 안내 | 텍스트 접수 흐름 |
| 21:37:35, 14.8초 | 제품명 `담결 세라 장벽 크림`, 광고 `1회 사용으로 120시간 보습 지속`, 합성 `report.pdf` 1개 | PDF 7쪽·증빙 1개로 표시하고 합성 자료임을 인식. 효능 입증은 확정하지 않음 | 첨부 내용 인식과 접수 안내 |
| 21:43:22, 12.6초 | 제품명 `테스트 보습크림`, 기초화장용·인터넷 광고·기능성 해당 없음. 광고 문구 미작성·광고시안 없음·증빙 미제출 | `보완 필요`로 표시하고 광고 문구 또는 광고시안을 제출하도록 안내. 기존 입력을 채운 전체 양식 반환 | 광고 문구·시안이 모두 없는 입력의 보완 안내 |

PDF 실행에는 저장소의 [7쪽 합성 시험보고서](../evals/dev/evidence/cases/case-01-normal/report.pdf)를 사용했습니다. 이 실행은 B의 PDF 추출·증빙 검증 API를 호출한 결과가 아니며, 인용 페이지 정확성이나 광고 주장에 대한 판단 정확도를 검증하지 않았습니다.

채팅 입력 카드 자체에 작은 임시 PDF를 고정해 실행한 조사에서는 출력에 텍스트만 나타났고 해당 카드의 로그는 확인되지 않았습니다. 이 결과로 원본 바이트나 다운로드 URL이 외부 MCP에 전달되는지 알 수 없었습니다. 조사를 마친 뒤 카드에 고정한 시험 파일을 제거하고 저장해 다음 신청에 시험 파일이 섞이지 않도록 했습니다.

광고 문구·광고시안이 모두 없는 실행에서는 “광고 문구나 광고시안 중 하나가 아직 없어 신청 입력을 완료할 수 없습니다.”라고 안내했습니다. 문구 직접 입력 또는 광고시안 파일 첨부를 선택하도록 했으며 입력 완료로 처리하지 않았습니다. 이 기록은 Playground의 접수 안내 검증이며 서버의 신청 저장이나 검토 API 실행을 뜻하지 않습니다.

## PDF 원본 전달의 현재 경계

채팅에서 PDF 내용을 읽은 것과 원본 PDF를 Worker로 보낸 것은 서로 다른 확인입니다. 현재 파트너 Agent에는 외부 MCP 도구가 없고, 빌더 원본 PDF의 R2 저장·파일 ID 발급·B 검증 연결도 완료하지 않았습니다. 추가한 Session Workspace의 원본 복사 기능은 배포 API 실행에서 확인해야 합니다.

공식 문서와 인증된 연동 안내 MCP 조회에서 확인한 범위는 다음과 같습니다.

| 공식 문서 | 확인한 기능 | 이 작업에서 아직 확인하지 못한 부분 |
| --- | --- | --- |
| [채팅 입력](https://docs.be-myagent.ai/provider-guide/flow/nodes/chat-input) | 첨부 내용을 읽는 카드에 메시지와 파일을 전달. 작업 공간으로 원본을 넘기는 별도 옵션 | 외부 MCP에 전달되는 원본 파일 인자·URL |
| [API 요청](https://docs.be-myagent.ai/provider-guide/flow/nodes/api-request) | URL·메서드·JSON 본문·헤더 설정. cURL 입력을 설정 칸으로 변환 | 원본 첨부의 multipart·바이너리 업로드 지원 |
| [세션 작업 공간](https://docs.be-myagent.ai/provider-guide/flow/nodes/session-workspace) | 배포 Agent를 API 키로 호출할 때 첨부 원본을 `input/`에 배치 | Playground·Marketplace 화면에서는 이 도구가 실행되지 않음. 외부 MCP 원본 전달 규약도 별도 확인 필요 |
| [릴리즈 Endpoint 호출](https://docs.be-myagent.ai/provider-guide/testing/endpoints) | 호출자가 `files`의 `filename`·`mime_type`·`data_base64`로 빌더에 파일 전달 | 이는 호출자 → 빌더 형식이며 빌더 → 외부 MCP 형식을 확정하지 않음 |
| [플로우 포팅](https://docs.be-myagent.ai/provider-guide/flow/porting) | 사용자 발급 키로 공식 MCP 인증 및 카드·MCP 서버 규격 조회 성공 | 외부 MCP로 첨부 원본·다운로드 URL·접근 권한을 전달하는 경로는 확인되지 않음 |

공식 포팅 MCP 주소는 `https://agentflow-porting.mcp.be-myagent.ai/mcp`입니다. 사용자 발급 키를 `x-api-key` 헤더로 전달해 인증했고, 카드·MCP 서버 규격과 매핑 규칙을 조회했습니다. 최초 조회의 `list_missing_features` 결과도 함께 확인했습니다. 키 값은 문서·프롬프트·로그에 기록하지 않습니다. 이 조회 연결은 파트너 Agent의 광고 검토 도구 연결을 뜻하지 않습니다.

빌더 안내 조회에서 결과가 6,000자로 잘리는 현상은 도구 결과 상한을 100,000으로 올려도 동일했습니다. 임시 로컬 MCP 클라이언트로 직접 조회해 다음 11건의 전체 응답을 확보했습니다. 모두 HTTP 200, `isError: false`이며, 텍스트 블록을 JSON으로 읽은 값과 `structuredContent`가 같고 잘림 표시가 없음을 확인했습니다.

- `get_node` 7건: API 요청, MCP 도구, 채팅 입력, 저장소 파일 쓰기, 유형 변환, 세션 작업 공간, 저장소 파일 불러오기
- `get_mcp_server_spec` 1건
- `find_mapping_rules` 2건: 파일 관련 조회와 전체 조회
- `list_nodes` 1건: 파일·Knowledge 분류

따라서 현재 조사의 제한은 규격 응답이 잘려 읽히지 않는 문제가 아닙니다. 전체 규격을 확인했으나 외부 MCP에 첨부 원본·다운로드 URL·접근 권한을 전달하는 지원 경로를 아직 확인하지 못한 상태입니다. 공식 MCP 도구 카드의 고정 호출은 결과 전체가 글로 6,000자를 넘으면 표로 만들지 못해 실행 오류가 난다는 제한도 확인했습니다.

확인한 채팅 입력의 출력 포트는 `Message`입니다. `attachment_as_workspace_file` 옵션은 배포 Agent를 API로 호출하고 세션 작업 공간이 연결된 경우 원본을 `input/<filename>`에 배치하며, Playground·Marketplace 화면에서는 해당 도구가 제공되지 않습니다. 이 작업 공간 경로만으로 외부 Worker가 파일을 내려받거나 읽을 권한을 얻는 것은 아닙니다. 조회한 규약에서는 외부 MCP에 원본 바이트·다운로드 URL·접근 권한을 전달하는 경로를 확인하지 못했습니다. 이를 플랫폼 전체에서 원본 전달을 지원하지 않는다는 결론으로 확대하지 않습니다.

실제 파일 출력도 별도로 조사했습니다. 채팅 입력에 합성 PDF 약 2 KiB를 첨부하고 `PDF-RAW-REFERENCE-PROBE-20261208` 메시지를 넣어 **채팅 입력 → 유형 변환(Data)**을 실행했습니다. 출력은 정확히 다음과 같았습니다.

```json
{"text":"PDF-RAW-REFERENCE-PROBE-20261208"}
```

이 실행에서 원본 바이트·다운로드 URL·`files` 속성은 나오지 않았습니다. 이 결과만으로 플랫폼의 모든 파일 전달 기능이 없다고 단정하지 않으며, 현재 확인한 경로로 원본 전달을 구현할 수 없다는 한계로 기록합니다. 이 조사에서도 외부 Worker로 PDF를 전송하거나 R2 저장을 실행하지 않았습니다.

조사용 임시 파일·카드는 저장하지 않고 편집기를 다시 불러온 뒤 제거된 것을 확인했습니다. 기존 MCP 테스트 Agent의 4개 카드·3개 연결선과 echo 지시문·기본 입력이 복원된 상태를 확인했으며, 앞서 완료한 접수 테스트 3건은 유지합니다. 별도 업로드 화면이나 확인되지 않은 파일 전달 API는 구현하지 않았습니다.

기존 Worker의 MCP 요청 본문 제한은 32 KiB이며 증빙 저장은 PDF 1~4개, 파일당 10 MiB입니다. [증빙 저장·조회 계약](../docs/evidence-storage.md)의 `access_token`은 신청별 파일 조회 권한입니다. 원본 전달을 구현할 때도 이 값을 모델이 읽는 도구 결과나 프롬프트에 포함하지 않아야 합니다.

## 추가 첨부 경로 조사

사용자는 **원본 PDF 전달을 필수로 유지하고 추출 텍스트 전달은 최후의 대안으로 보류**했습니다. 아래 시험은 원본을 얻을 경로를 확인하기 위한 조사이며, 새 MCP 도구·텍스트 저장 코드·A → B 계약 변경으로 이어지지 않았습니다.

| 조사 경로 | 관찰한 결과 | 확인 범위 |
| --- | --- | --- |
| 파트너 Playground 첨부 UI | 23:04:43 완료, 26.7초. 약 2 KiB 합성 `cosmetics-builder-probe.pdf`의 첨부 칩에는 파일명·크기·빼기만 표시 | 확인한 화면에서 원본 다운로드 링크를 찾지 못함 |
| MCP 테스트 Agent의 채팅 입력 → 채팅 출력 직결 | 채팅 입력 143 ms, 채팅 출력 10 ms. 출력 검사창에 입력 문구와 첨부 파일명·본문 표시. Agent·LLM 실행 없음 | 첨부 텍스트 출력만 확인. 다음 노드·MCP 수신은 미검증 |
| 채팅 입력 → Unstructured API의 `file_path` | 합성 PDF를 첨부했지만 입력 문구 `PDF-ORIGINAL-PATH-PROBE-20261208`을 파일 경로로 해석. `쓸 수 없는 파일 경로입니다` 오류와 파일 업로드 후 다시 선택하라는 안내 | 유효한 원본 파일 경로를 얻지 못함. 네트워크 전송 성공 확인 아님 |
| 채팅 입력 → 유형 변환(DataFrame) | 채팅 입력 146 ms, 유형 변환 6 ms. 표의 `text` 열과 입력 문구만 표시 | 파일 URL·ID·원본 바이트는 나오지 않음 |

채팅 출력 직결의 출력 검사창에서는 다음 텍스트를 확인했습니다. 모두 조사용 합성 입력이며 실제 효능 증빙이 아닙니다.

```text
DIRECT-ATTACHMENT-PROBE-20261208

[첨부 문서: cosmetics-builder-probe (3).pdf]
Synthetic evidence transfer test
Product: Demo Moisture Cream
Claim: 120-hour moisturization
Marker: COSMETICS-PDF-TRANSFER-20261208
no real efficacy evidence.
```

앞선 Data 변환에서 첨부 본문이 나오지 않았다는 결과는 해당 변환 경로의 관찰입니다. 채팅 출력 직결에서는 LLM 재작성 없이 첨부 텍스트가 나왔으므로, 텍스트 추출에 반드시 모델 재출력이 필요하다고 판단하지 않습니다. 다만 출력 검사창의 문자열이 다음 노드나 외부 MCP 입력으로 그대로 전달되는지는 확인하지 않았습니다. 고정 MCP 호출에서 `echo`를 선택해도 인자 입력 칸이 나타나지 않아 수신 검증 전에 중단했습니다. 텍스트 출력은 PDF 원본의 전달·보존이나 페이지·표 구조 보존을 증명하지 않습니다.

공식 Unstructured API 전체 규격은 `api_url` 설정과 서버 파일 경로를 가리키는 `file_path` 입력(Data 또는 Message)을 명시합니다. `file_path` 포트가 Message를 받는다는 사실만으로 채팅 첨부의 원본 파일이 전달되지는 않았습니다. 시험의 전송 주소는 기존 staging `/api/evidence`였고 실제 인증 키 대신 가짜 probe 문자열만 사용했습니다. 오류 결과로 실제 파일 전송이나 R2 저장이 성공했다고 기록하지 않습니다. 공식 원문과 실행 로그는 저장소에 복제하지 않습니다.

위 임시 UI 변경은 저장하지 않고 편집기를 다시 불러와 취소했습니다. 기존 MCP 테스트 Agent의 4개 카드·3개 연결선, 원래 echo 지시문·기본 입력, 도구 모드 켬을 복원하고 Save 버튼 비활성화와 모든 변경 저장 표시를 재확인했습니다. 파트너 릴리즈는 다시 확인했을 때도 플랫폼 운영자 검수 중·Marketplace 미공개였고 배포 버튼은 비활성화되어 있었습니다. **원본 PDF 전달과 배포 API의 원본 시험은 여전히 미완료**입니다.

## MCP 클라이언트 지원 선언 실측

2026-12-08 커밋 `6454a64`의 진단 기능을 [GitHub Actions #48081542646](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48081542646)으로 staging에 배포했습니다. 기존 MCP 테스트 Agent에서 편집기 echo를 실행하고, 이어 Playground 채팅에 합성 PDF와 `CHAT-PDF-CAPABILITY-PROBE-20261208`을 첨부해 실행했습니다. Playground 실행은 23:29:39 KST에 7.3초로 완료됐습니다. 파트너 Agent 구성은 변경하지 않았습니다.

| 확인 항목 | 실측 결과 |
| --- | --- |
| 도구 목록·호출 | `tools/list`·`tools/call` HTTP 200 |
| 프로토콜·선언 출처 | `2026-07-28`, `request_envelope` |
| 파일 전송 확장 | `files_declared`, `files_upload_declared`, `files_download_declared` 모두 `false` |
| MCP Apps UI | `ui_declared`, `ui_html_declared` 모두 `false` |
| 추가 입력·작업 경로 | elicitation form·URL, roots 선언 모두 `false` |
| 확인 대상 파일 필드 | `metadata_file_fields_present`, `argument_file_fields_present` 모두 `false` |
| 채팅 PDF 결과 | 합성 입력 표식과 추출 본문 표시. 원본 PDF의 Worker 전달은 확인되지 않음 |

최신 프로토콜의 호출별 선언을 읽었으므로 legacy stateless 서버에서 `initialize` 정보를 잃은 결과는 아닙니다. 그러나 이때 서버는 echo만 제공하고 파일 확장을 광고하지 않았으므로 **선언 부재만으로 클라이언트의 파일 확장 지원 여부를 판정할 수 없습니다.** 진단 로그는 허용한 지원 여부·버전·출처·HTTP 상태만 출력했고 원문·인증 헤더·파일 식별자·경로는 기록하지 않았습니다. 아래에서 서버 광고 후 실제 파일 호출을 추가 시험했습니다.

공식 연동 안내의 `list_missing_features`에서는 사용자가 새 입력 블록을 등록하는 기능을 사용할 수 없는 것으로 안내됐습니다. 당시 MCP Apps 지원 선언이 없었고 새 업로드 화면을 제외한 범위였으므로 Apps UI는 시험하지 않았습니다. 이후 허용한 채팅 내부 UI의 조사 범위는 [다음 확인](#다음-확인)에 정리합니다. 파일 확장은 이 초기 관찰과 아래 적극 시험을 구분합니다.

이 조사 당시의 기준은 **새 화면이나 별도 업로드 화면을 만들지 않고 채팅 첨부를 유지하며, 다른 회사의 기존 서비스에서도 API로 연동할 수 있는 형태**였습니다. 회사의 기존 채팅에서 받은 PDF를 빌더 배포 API의 `files`로 전달하고 Session Workspace에서 원본을 처리하는 흐름은 별도 업로드 화면이 필요 없는 후보입니다. [공식 Endpoint 파일 첨부 규약](https://docs.be-myagent.ai/provider-guide/testing/endpoints#sessions-and-files)은 `POST /agent/v1/run`에 `filename`·`mime_type`·`data_base64`를 담은 `files` 배열을 보내도록 안내하며 API 키의 `files` 권한이 필요합니다. 다만 현재까지 이 후보의 실행은 검증하지 않았습니다. Workspace에서 Worker/R2로 원본을 보내는 외부 전송 방식과 권한도 별도로 검증해야 합니다. 사용자 채팅에서 파일을 받는 방식과 빌더 API로 전달하는 방식은 해당 회사의 기존 연동 지점에서 확인해야 합니다.

릴리즈 `0.1.0`은 다시 확인했을 때도 플랫폼 운영자 검수 중이었으며 배포 버튼은 비활성화 상태였습니다. 임시 테스트 브라우저 탭은 닫았고 빌더 구성 변경은 남기지 않았습니다. 실측 후 staging 진단 설정을 `false`로 되돌리고, 커밋 `68faf43`의 [진단 종료 배포 #48082567139](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48082567139)를 완료했습니다.

## 파일 확장 광고 후 원본 전달 적극 시험

커밋 `6ce992e`를 [시험 배포 #48084301581](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48084301581)로 staging에 배포했습니다. 서버가 `maxInlineBytes: 8192`를 광고하고 `x-mcp-file` 도구를 제공한 상태를 시험했으며, 구현하지 않은 외부 업로드 `upload`는 광고하지 않았습니다. 빌더 리소스를 기존 인증 그대로 다시 저장해 두 도구로 갱신하고, MCP 테스트 Agent에서 `probe_pdf_original`을 선택했습니다. 모델은 `claude-haiku-5-5`였습니다.

| 시험 | 결과 |
| --- | --- |
| 서버 원격 직접 확인 | `server/discover`·`tools/list` HTTP 200, inline 8KiB 광고·`x-mcp-file` 확인. 합성 PDF 직접 호출은 `matched: true`, `received_bytes: 1997` |
| Playground 원본 첨부, 23:44:20 KST·7.3초 | 모델이 원본 첨부 연결 불가를 안내하고 도구를 호출하지 않음 |
| 동일 PDF와 메타데이터를 함께 제공한 대조, 23:45:41 KST·8.7초 | 실제 `tools/call` HTTP 200, `matched: false`, `outcome: not_received`, `received_bytes: 0`. 고정 진단 이벤트에서도 확인 |

대조 요청에 준 ID `synthetic-probe-file`은 시험용 문자열이며 플랫폼 파일 ID가 아닙니다. 파일명·MIME·크기도 직접 제공했지만 base64를 생성하거나 원본으로 꾸미지 않았습니다. 빌더의 실제 `server/discover`·`tools/list`·`tools/call`은 `2026-07-28`로 관찰됐습니다. 파일·UI 확장 지원 선언은 없었고, 대조 호출의 `argument_file_fields_present`만 `true`였습니다. 이는 파일 객체가 들어왔다는 뜻이며 원본 바이트 수신을 뜻하지 않습니다.

**현재 Playground 채팅 첨부 → 이번 inline 8KiB 파일 확장 시험에서 원본 자동 연결은 확인되지 않았습니다.** 원격 직접 호출의 성공은 서버 수신 기능 검증이며 빌더 전달 성공이 아닙니다. 플랫폼 전체 미지원이나 대용량 외부 업로드의 불가능까지 단정하지 않습니다. 이 시험은 원본 필수·새 업로드 UI 제외라는 당시 범위에서 수행했습니다.

커밋 `96cf598`의 [종료 배포 #48085667240](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48085667240)를 완료해 진단·파일 시험 두 플래그를 원격 staging에서도 껐습니다. 원격 `server/discover`에 파일 확장이 없고 `tools/list`에서 시험 도구가 사라졌으며 `echo`가 정상 동작하는지 확인했습니다.

빌더 리소스를 다시 저장해 `echo` 도구 1개만 확인했습니다. 시험 Agent는 원래 지시문·echo 도구로 복원하고 저장·재조회해 4개 카드·3개 연결을 확인했습니다. 이후 기본 입력을 실행해 `Actions 재배포 확인`과 `echo-CD-48047519831` 문구가 정상 출력되는 것도 확인했습니다. 임시 탭은 모두 닫았고 최종 파트너 구성은 변경하지 않았습니다. 이는 실험 종료·기존 연결 복원 확인이며 원본 PDF 전달 완료는 아닙니다.

## 기존 A 업로드 API의 공개 PDF 확인

사용자 제공 한국소비자원 공개 PDF를 로컬에서 내려받아 기존 staging A 업로드 API로 보냈습니다. 이 확인은 빌더 첨부나 MCP 가져오기 도구를 거치지 않았습니다.

| 확인 항목 | 결과 |
| --- | --- |
| 원본 크기 | 1,095,440 bytes |
| 로컬 문서 확인 | 19쪽, 텍스트가 있는 페이지 19쪽, 추출 텍스트 15,279자 |
| 기존 A API 업로드 | HTTP 201 |
| 신청 토큰으로 원본 조회 | HTTP 200, 원본 SHA-256 일치 |
| 토큰 없는 조회 | HTTP 401 |

원본과 조회 파일의 SHA-256은 `3d404c72b78dd84456f108efcbffd340d94450d2232f6f4079c917f57337fabb`였습니다. 기존 저장·조회 기반이 이 PDF를 보존한다는 확인이며, 빌더에서 원본이 전달됐거나 광고 증빙 검증이 완료됐다는 의미가 아닙니다. 신청 토큰은 기록하지 않습니다.

## 다음 확인

2026-12-09 사용자는 **별도 페이지로 이동하는 업로드 화면은 제외하되, 같은 빌더 채팅 안에서 파일을 선택해 우리 서버로 보내는 UI는 허용**했습니다. 원본 PDF 보존과 타사 API 연동 요구는 유지하며 추출 텍스트 대안은 계속 보류합니다.

[MCP Apps](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx) 진단 도구를 구현하고 실제 Playground에서 시험했습니다. **도구 호출은 성공했으나 UI 리소스 조회·채팅 내부 선택창 표시는 관찰되지 않았고, 원본 파일 전송은 미완료입니다.** [실측 결과](#채팅-내부-mcp-apps-선택창-실측)를 참고합니다.

1. 현재 Playground에서는 Apps 도구 호출 후에도 선택창이 표시되지 않았습니다. 다른 클라이언트나 플랫폼의 지원 변경을 확인할 때는 `resources/read`와 실제 화면·선택 동작을 다시 검증해야 합니다. HTML 문자열 출력이나 도구 호출 성공만으로 UI 지원을 판단하지 않습니다.
2. UI 지원을 확인하면 원본 PDF를 Worker로 전송해 크기·SHA-256 및 R2 저장·조회까지 검증합니다. 서버 인증 키와 신청 접근 토큰은 모델용 결과·프롬프트·로그에 노출하지 않습니다.
3. 배포 API와 Session Workspace 경로도 후보로 유지합니다. 운영자 검수 승인·비공개 배포 후 원본 복사·해시와 외부 전송 방식·권한을 확인해야 합니다.

[공식 공모전 안내](https://arena.aifactory.space/bemyagent)의 빌더 운영 엔드포인트 제출 기준은 유지합니다. Marketplace 공개 자체는 제출 필수 조건이 아닙니다. 제공사 문의는 사용자 요청에 따라 진행하지 않습니다. 실제 원본 수신과 보존을 확인하기 전에는 전달 완료로 기록하지 않습니다.


## 공개 예시 Agent의 문서 처리 조사

2026-12-08 Marketplace의 상세·Trial 입력 화면과 공급자 공개 목록을 확인했습니다. 공개 화면에는 빌더 연결도·소스·복제 메뉴가 없어서 내부 노드나 외부 MCP에 보내는 데이터 형식은 확인하지 못했습니다.

| 예시 | 공개된 입력·처리 제한 | 확인할 수 없는 것 |
| --- | --- | --- |
| [긴 문서 요약 비교](https://www.be-myagent.ai/agents/af-agent-95f2afd9) | PDF·DOCX·TXT·MD 입력, 스캔 이미지처럼 글자를 읽을 수 없는 파일은 처리 불가, Markdown 결과 | 원본 바이트의 도구 전달 여부 |
| [안내문 기반 FAQ 상담원](https://www.be-myagent.ai/agents/af-faq-45e643be) | 안내문에서 근거 문장을 찾아 답변, 글자를 읽을 수 없는 스캔 파일은 처리 불가 | 원본 파일 참조·다운로드 API |
| [반복 문서 일괄 작성](https://www.be-myagent.ai/agents/af-agent-b45e329a) | 양식과 CSV·XLSX 명단 입력, 결과는 글로 제공, 파일 생성·인쇄·발송은 하지 않음 | 원본 양식의 바이너리를 유지하는 구현 |
| [엑셀 CSV 분석 리포트](https://www.be-myagent.ai/agents/af-csv-92eac811) | 표 계산·검산, Markdown 리포트, 차트 이미지 생성과 파일 수정·저장은 하지 않음 | 외부 도구가 원본 XLSX를 직접 여는지 여부 |

Trial에는 원본 파일 7일 보관이 안내돼 있습니다. 이는 플랫폼 보관 정책이며 외부 MCP의 원본 접근 권한을 뜻하지 않습니다. 위 기능은 추출한 텍스트·표로도 구현할 수 있으므로 기능 설명만으로 원본 전달을 확정하지 않습니다. 실제 내부 구성을 확인한 결과와도 구분합니다. 사용자의 요청에 따라 고객지원 문의는 발송하지 않았습니다.


가까운 공식 제작 템플릿은 다음과 같습니다. 이를 위 상품의 실제 내부 구성으로 간주하지 않습니다.

- [분류·추출](https://docs.be-myagent.ai/provider-guide/flow/templates/extract): 첨부 채팅 입력 → Agent(계산기 도구) → 채팅 출력.
- [문서 질의응답](https://docs.be-myagent.ai/provider-guide/flow/templates/knowledge): 저장소 파일 불러오기의 문서 내용 → 프롬프트 → 모델 → 출력. 원본 바이너리를 외부로 넘기는 구성은 아닙니다.
- [세션 작업 공간](https://docs.be-myagent.ai/provider-guide/flow/templates/workspace): 실제 `input/` 파일 처리와 `out/` 결과 파일 생성. 배포 Agent API 호출에서만 동작한다는 제약은 동일합니다.


## 별도 HTTP 업로드 확장 실측

2026-12-09 커밋 `57e8445`를 [시험 배포 #48089666545](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48089666545)로 staging에 배포했습니다. `upload: {}`, `maxInlineBytes: 0`과 `x-mcp-file`을 광고하고 실제 PUT 수신·해시 검증·재호출 확인 기능을 제공한 상태로 시험했습니다.

| 시험 | 관찰 결과 |
| --- | --- |
| 인증된 직접 HTTP 호출 | discovery·도구 스키마 확인. 지원 선언 없는 호출은 HTTP 400·JSON-RPC -32021. 선언 있는 호출은 `upload_required` → 같은 Worker에 PUT 204 → 재호출 `matched: true`, 1,997 bytes |
| 빌더 자연어 요청, 00:10:38 KST | 입력 필터가 프롬프트 공격으로 분류해 0.5초 만에 차단. 파일 전송 지원 판단 근거로 사용하지 않음 |
| 일반 문장으로 요청, 00:11:11 KST·16.8초 | 실제 파일 연결 정보가 없다는 응답, 도구 미호출. 모델 설명만으로 미지원 결론을 내리지 않음 |
| 알려진 메타데이터 대조, 00:11:31 KST·9.7초 | 실제 `tools/call`에서 파일 필드 있음, `files_upload_declared: false`, HTTP 400. 고정 이벤트 `not_supported`, 수신 0 bytes. 화면에도 Missing required client capabilities 오류 표시 |

대조의 ID는 플랫폼 첨부 ID가 아닌 시험용 식별자입니다. 빌더가 서버의 확장 광고와 파일 도구를 읽은 뒤에도 요청별 지원 선언은 없었습니다. 이 실행은 업로드 협의 단계에서 종료됐고 빌더가 원본을 PUT한 성공 기록은 없습니다. 직접 호출의 성공은 서버 수신 검증만 의미하며, 빌더 → 원본 R2 저장 → B 연동 완료가 아닙니다. 플랫폼 전체나 승인 후 배포 API의 동작까지 불가능하다고 확대하지 않습니다.

제품 테스트 147개·메타데이터 테스트 14개·로컬/staging/production dry-run 빌드가 통과했습니다. 인증·만료·토큰 위조·인자 변경·재시도·기존 echo·정리 연결을 별도 리뷰했습니다. 시험 Agent는 원래 echo 지시문·도구로 복원하고 저장·재조회했으며 Playground의 합성 첨부도 해제했습니다. 세 플래그를 `false`로 되돌린 커밋 `9b6320e`의 [종료 배포 #48090707127](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48090707127)가 성공했습니다. 원격 discovery의 파일 확장 제거·시험 도구 제거·echo 동작을 확인했습니다. 빌더 리소스도 echo 1개로 다시 읽고 복원 Agent의 실행에서 `Actions 재배포 확인 / echo-CD-48047519831` 원문 출력을 확인했습니다(에이전트 4.7초, MCP 422ms). 로그 관찰과 임시 탭을 종료했습니다. 최종 파트너 Agent 구성은 변경하지 않았습니다.


## 채팅 내부 MCP Apps 선택창 실측

2026-12-09 커밋 `82e5163`을 [시험 배포 #48094389039](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48094389039)로 staging에 배포했습니다. 별도 페이지로 이동하지 않고 채팅 내부 파일 선택창을 표시할 수 있는지 확인하는 시험입니다. `probe_inline_file_ui`의 표준 UI 메타데이터와 `ui://cosmetics-probe/file-picker.html` 리소스를 실제로 제공했습니다. 리소스는 PDF 이름·크기만 로컬 표시하며 파일 읽기·전송·저장 기능은 없습니다.

| 확인 | 결과 |
| --- | --- |
| 로컬 구현 | 제품 156개·메타데이터 14개·3개 환경 dry-run 빌드 통과. 독립 리뷰에서 실제 HTML script 파싱·handshake·파일명/크기 로컬 표시 및 비전송 확인 |
| 원격 직접 대조 | 도구 메타데이터·리소스 목록·읽기·호출 모두 HTTP 200. `text/html;profile=mcp-app`, 4,061 bytes HTML과 파일 선택 input 확인 |
| 빌더 준비 | 기존 인증을 유지해 MCP 리소스를 다시 저장하고, 시험 Agent의 연결을 다시 선택해 `probe_inline_file_ui`를 호출하도록 지정 |
| Playground 00:32:55 KST·13.6초 | `tools/call` HTTP 200, `mcp_apps_ui_probe`의 `tool_called` 관찰. `resource_read`는 관찰되지 않음 |
| 실제 화면 | 텍스트 응답만 표시. 선택창 없음, 화면 DOM iframe 0개. `ui_declared`·`ui_html_declared` 모두 false |

직접 대조는 빌더 관찰 로그를 시작하기 전에 실행했으므로 직접 `resources/read` 성공과 빌더 요청을 혼동하지 않았습니다. 호출 모델은 `claude-haiku-5-5`였으며 합성 PDF조차 선택·전송하지 않았습니다. **이 시험 구성의 빌더 Playground는 UI 메타데이터를 가진 도구를 호출했으나 UI 리소스를 표시하지 않았습니다.** 모든 클라이언트·승인 후 배포 API까지 미지원이라고 단정하지 않습니다.

같은 채팅 안에 첨부창을 넣으려면 채팅 클라이언트의 화면 확장 지원이 필요합니다. 현재 확인한 ChatInput·ChatOutput 설정에는 사용자 지정 업로드 URL이나 HTML/iframe 렌더러가 없습니다. 서버가 파일을 받을 수 있다는 사실만으로 빌더 채팅에 첨부창을 추가할 수 있는 것은 아닙니다. 임의 HTML 실행·CSP 우회는 시도하지 않았습니다.

시험 플래그를 모두 false로 되돌린 `6e3e8a3`의 [종료 배포 #48095132428](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48095132428)가 성공했습니다. 원격에서 시험 도구·UI 리소스가 사라지고 echo가 정상인지 확인했습니다. 빌더 리소스와 편집기 도구 목록을 다시 읽어 echo 1개로 갱신하고 원래 지시문을 저장·재조회했습니다. 실제 실행에서도 `Actions 재배포 확인 / echo-CD-48047519831` 원문 반환을 확인했습니다(Agent 3.2초, MCP 332ms). 로그 관찰과 임시 탭을 종료했고 최종 파트너 구성은 변경하지 않았습니다.


## 이미지 원본 전달 실측

2026-12-09 커밋 `6171de9`를 [시험 배포 #48100633837](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48100633837)로 staging에 배포했습니다. 기존 PDF 결과를 이미지로 일반화하지 않고, 64×64·245 bytes의 별도 합성 PNG를 실제 Playground에 첨부했습니다. 실제 제품·개인정보는 없으며 원본 SHA-256은 [fixture 설명](../tests/fixtures/README.md#이미지-원본-전달-png)에 기록했습니다.

`probe_png_original`은 원본 바이트(`file.data` 또는 PNG data URL)와 HTTPS 참조만 전달된 경우를 구분합니다. HTTPS 참조는 자동 조회하지 않고, 정확한 크기·PNG 서명·고정 SHA-256이 모두 일치할 때만 성공으로 표시합니다. 원본이 없는 경우 빈 인자로 호출할 수 있으므로 모델에게 식별자·주소·base64를 만들게 하지 않습니다.

| 확인 | 결과 |
| --- | --- |
| 로컬 | 제품 테스트 185개·메타데이터 14개·3개 환경 dry-run 빌드 통과. 독립 리뷰에서 원본 일치, 변조·크기 제한·인증·URL 비조회/비노출 확인 |
| 원격 직접 대조 | `file.data`와 PNG data URL 모두 HTTP 200·`matched: true`·245 bytes. 빈 입력은 `not_received`, HTTPS 참조만 입력하면 `reference_only` |
| 빌더 실제 실행 | Playground 01:04:23 KST 완료·18.0초. `claude-haiku-5-5`로 첨부 파일 업로드 완료·245 B 표시 후 호출 |
| 모델의 이미지 해석 | 2×2 격자의 좌상 빨강·우상 파랑·좌하 초록·우하 노랑을 정확히 설명 |
| MCP 원본 수신 | 실제 `tools/call` HTTP 200. 고정 로그 `mcp_image_extension_probe`: `not_received`, `received_bytes: 0` |
| 참조·확장 선언 | 파일/이미지 후보 필드가 인자·메타데이터에 없음. 파일·UI 확장 지원 선언도 없음 |

직접 대조는 빌더 로그 관찰 전에 수행해 서버 자체 수신 확인과 실제 빌더 전송을 구분했습니다. 진단의 후보 필드에는 기존 file 필드 외 image·images·image_url·data·url을 추가했지만 값은 기록하지 않았습니다. 후보 키가 없다는 사실을 모든 숨은 전달 경로가 없다는 증거로 확대하지 않습니다.

**이번 빌더 Playground 구성에서는 모델이 이미지를 보았지만, 우리 MCP에는 원본 이미지나 참조 URL이 전달되지 않았습니다.** 모델이 출력한 재첨부 안내는 원본 전달 해결책으로 검증되지 않았습니다. 원본 수신량 0이므로 리사이즈·재인코딩 여부도 판단하지 않습니다. 승인 후 배포 API나 다른 클라이언트의 동작까지 이 결과로 단정하지 않습니다.

시험 플래그를 false로 되돌린 `1b5deae`의 [종료 배포 #48101626362](https://github.com/wjdalswl/cosmetics-ad-review/actions/runs/48101626362)가 성공했습니다. 원격 시험 도구 제거·echo 반환을 확인했고, 빌더 리소스와 편집기 목록도 echo 1개로 갱신했습니다. 합성 이미지 첨부를 해제하고 원래 지시문을 저장·재조회한 뒤 실제 echo 실행에서 `Actions 재배포 확인 / echo-CD-48047519831` 원문을 확인했습니다(Agent 3.5초, MCP 409ms). 로그 관찰과 임시 탭을 종료했으며 최종 파트너 Agent는 변경하지 않았습니다.
