import {
  validateEvidenceVerificationRequest, validateRegulationSearchRequest,
  type EvidenceVerificationRequest, type RegulationSearchRequest,
} from '../shared/contracts/types';
import {
  parseEvidenceVerificationResponse, parseRegulationSearchResponse,
  type EvidenceVerificationResponse, type RegulationSearchResponse,
} from './b-responses';
import { createMockBTransport, type MockScenario } from './b-mock';
import type { BCallContext, BTransport } from './b-transport';

export interface BClient {
  readonly mode: 'mock' | 'live';
  searchRegulations(request: RegulationSearchRequest, context?: BCallContext): Promise<RegulationSearchResponse>;
  verifyEvidence(request: EvidenceVerificationRequest, context?: BCallContext): Promise<EvidenceVerificationResponse>;
}

export type BClientOptions =
  | { mode: 'mock'; scenario?: MockScenario; delayMs?: number }
  | { mode: 'live'; transport: BTransport };

/** mode는 A 내부 설정입니다. B에게 보내는 JSON에는 추가하지 않습니다. */
export function createBClient(options: BClientOptions): BClient {
  const transport = options.mode === 'mock' ? createMockBTransport(options) : options.transport;
  return {
    mode: options.mode,
    async searchRegulations(request, context = {}) {
      const input = validateRegulationSearchRequest(request);
      // 증빙 접근 토큰은 규정 검색 구현체에 전달하지 않습니다.
      const response = await transport.searchRegulations(input, { signal: context.signal });
      return parseRegulationSearchResponse(response, input);
    },
    async verifyEvidence(request, context = {}) {
      const input = validateEvidenceVerificationRequest(request);
      const response = await transport.verifyEvidence(input, context);
      return parseEvidenceVerificationResponse(response, input);
    },
  };
}
