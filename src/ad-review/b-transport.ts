import type { EvidenceVerificationRequest, RegulationSearchRequest } from '../shared/contracts/types';

/** A의 서버 실행 문맥. JSON 요청·화면 데이터·예시 파일에는 넣지 않습니다. */
export interface BCallContext {
  accessToken?: string;
  signal?: AbortSignal;
}

/** B의 구현이나 HTTP 경로가 정해져도 A의 호출부는 이 인터페이스를 유지합니다. */
export interface BTransport {
  searchRegulations(request: RegulationSearchRequest, context: BCallContext): Promise<unknown>;
  verifyEvidence(request: EvidenceVerificationRequest, context: BCallContext): Promise<unknown>;
}

export type BFailureKind = 'http' | 'network' | 'timeout' | 'aborted' | 'invalid_response' | 'configuration';

export class BTransportError extends Error {
  constructor(public readonly kind: BFailureKind, message: string, public readonly httpStatus?: number) {
    super(message);
    this.name = 'BTransportError';
  }
}

export interface HttpBTransportOptions {
  /** 실제 B 경로를 서버 설정에서 명시적으로 주입합니다. 임의의 경로를 가정하지 않습니다. */
  regulationUrl: string;
  evidenceUrl: string;
  serviceHeaders?: HeadersInit;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export function createHttpBTransport(options: HttpBTransportOptions): BTransport {
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new BTransportError('configuration', 'B 호출 제한 시간을 확인해 주세요.');
  }
  const serviceHeaders = new Headers(options.serviceHeaders);
  if (serviceHeaders.has('X-Evidence-Access-Token')) {
    throw new BTransportError('configuration', '신청별 토큰은 증빙 호출 문맥으로 전달해야 합니다.');
  }
  const fetcher = options.fetcher ?? fetch;

  async function post(url: string, request: RegulationSearchRequest, context: BCallContext, evidence: boolean) {
    const headers = new Headers(serviceHeaders);
    headers.set('Content-Type', 'application/json');
    if (evidence) {
      if (!context.accessToken || /[\r\n]/.test(context.accessToken)) {
        throw new BTransportError('configuration', '증빙 조회에 필요한 신청별 접근 토큰이 없습니다.');
      }
      headers.set('X-Evidence-Access-Token', context.accessToken);
    }
    if (context.signal?.aborted) throw new BTransportError('aborted', '검토 요청이 취소되었습니다.');
    const controller = new AbortController();
    let timedOut = false;
    const cancel = () => controller.abort();
    context.signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
      const response = await fetcher(url, {
        method: 'POST', headers, body: JSON.stringify(request), signal: controller.signal,
        // 신청별 파일 토큰을 리다이렉트 대상에 전달하지 않습니다.
        redirect: 'error',
      });
      if (!response.ok) throw new BTransportError('http', 'B API 호출을 완료하지 못했습니다.', response.status);
      try {
        return await response.json();
      } catch (error) {
        if (controller.signal.aborted) throw error;
        throw new BTransportError('invalid_response', 'B 응답을 JSON으로 읽을 수 없습니다.');
      }
    } catch (error) {
      if (timedOut) throw new BTransportError('timeout', 'B API 응답 대기 시간이 초과되었습니다.');
      if (context.signal?.aborted) throw new BTransportError('aborted', '검토 요청이 취소되었습니다.');
      if (error instanceof BTransportError) throw error;
      // 원격 오류 본문·URL·토큰을 화면 오류에 포함하지 않습니다.
      throw new BTransportError('network', 'B API에 연결하지 못했습니다.');
    } finally {
      clearTimeout(timer);
      context.signal?.removeEventListener('abort', cancel);
    }
  }

  return {
    searchRegulations: (request, context) => post(options.regulationUrl, request, context, false),
    verifyEvidence: (request, context) => post(options.evidenceUrl, request, context, true),
  };
}
