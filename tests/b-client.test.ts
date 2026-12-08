import { describe, expect, it } from 'vitest';
import requestExample from '../src/shared/contracts/evidence-request.example.json';
import searchExample from '../src/shared/contracts/regulation-search-response.example.json';
import evidenceExample from '../src/shared/contracts/evidence-response.example.json';
import { validateEvidenceVerificationRequest } from '../src/shared/contracts/types';
import { createBClient } from '../src/ad-review/b-client';
import { MOCK_SCENARIOS, createMockResponses } from '../src/ad-review/b-mock';
import { createHttpBTransport } from '../src/ad-review/b-transport';
import { parseEvidenceVerificationResponse, parseRegulationSearchResponse } from '../src/ad-review/b-responses';

const request = validateEvidenceVerificationRequest(requestExample);

describe('A consumer of the unchanged B contract', () => {
  it.each(MOCK_SCENARIOS)('provides contract-valid synthetic fixtures for %s', scenario => {
    const responses = createMockResponses(request, scenario);
    expect(parseRegulationSearchResponse(responses.regulations, request)).toEqual(responses.regulations);
    expect(parseEvidenceVerificationResponse(responses.evidence, request)).toEqual(responses.evidence);
  });

  it('binds mock responses to each request and does not share mutable data', async () => {
    const client = createBClient({ mode: 'mock' });
    const second = { ...request, claim_id: 'b58c41e2-9ea1-4c28-88af-2aebc95c8f62',
      evidence_file_ids: ['f73e832d-6e71-4a92-8c9e-1f97d59b83a1'] };
    const [firstResponse, secondResponse] = await Promise.all([
      client.verifyEvidence(request), client.verifyEvidence(second),
    ]);
    firstResponse.limitations.length = 0;
    expect(secondResponse.claim_id).toBe(second.claim_id);
    expect(secondResponse.comparisons[0].citations[0].document_id).toBe(second.evidence_file_ids[0]);
    expect(secondResponse.limitations).not.toHaveLength(0);
  });

  it('sends exactly the existing JSON and evidence header only on the evidence call', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json(url.endsWith('/evidence') ? evidenceExample : searchExample);
    }) as typeof fetch;
    const client = createBClient({ mode: 'live', transport: createHttpBTransport({
      regulationUrl: 'https://b.example.test/search', evidenceUrl: 'https://b.example.test/evidence', fetcher,
    }) });
    await client.searchRegulations(request, { accessToken: 'synthetic-context-only-token' });
    await client.verifyEvidence(request, { accessToken: 'synthetic-context-only-token' });
    for (const call of calls) {
      expect(JSON.parse(call.init.body as string)).toEqual(requestExample);
      expect(new Headers(call.init.headers).get('Content-Type')).toBe('application/json');
      expect(call.init.redirect).toBe('error');
    }
    expect(new Headers(calls[0].init.headers).has('X-Evidence-Access-Token')).toBe(false);
    expect(new Headers(calls[1].init.headers).get('X-Evidence-Access-Token')).toBe('synthetic-context-only-token');
  });

  it('never passes the evidence token to an injected regulation implementation', async () => {
    const client = createBClient({ mode: 'live', transport: {
      async searchRegulations(input, context) {
        expect(input).toEqual(request);
        expect(context).not.toHaveProperty('accessToken');
        return searchExample;
      },
      async verifyEvidence() { return evidenceExample; },
    } });
    await client.searchRegulations(request, { accessToken: 'synthetic-token' });
  });

  it('fails live evidence calls with missing context before making a request', async () => {
    let called = false;
    const transport = createHttpBTransport({
      regulationUrl: 'https://b.example.test/search', evidenceUrl: 'https://b.example.test/evidence',
      fetcher: (async () => { called = true; return Response.json(evidenceExample); }) as typeof fetch,
    });
    await expect(createBClient({ mode: 'live', transport }).verifyEvidence(request)).rejects.toMatchObject({ kind: 'configuration' });
    expect(called).toBe(false);
  });

  it('keeps HTTP, malformed JSON, network and cancellation failures distinct', async () => {
    const make = (fetcher: typeof fetch) => createBClient({ mode: 'live', transport: createHttpBTransport({
      regulationUrl: 'https://b.example.test/search', evidenceUrl: 'https://b.example.test/evidence', fetcher,
    }) });
    await expect(make((async () => new Response('private server details', { status: 503 })) as typeof fetch)
      .searchRegulations(request)).rejects.toMatchObject({ kind: 'http', httpStatus: 503 });
    await expect(make((async () => new Response('not json')) as typeof fetch)
      .searchRegulations(request)).rejects.toMatchObject({ kind: 'invalid_response' });
    const network = make((async () => { throw new Error('sensitive upstream URL'); }) as typeof fetch);
    await expect(network.searchRegulations(request)).rejects.toMatchObject({ kind: 'network', message: 'B API에 연결하지 못했습니다.' });
    const controller = new AbortController(); controller.abort();
    await expect(network.searchRegulations(request, { signal: controller.signal })).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('aborts a slow HTTP request when its configured deadline expires', async () => {
    const fetcher = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })) as typeof fetch;
    const transport = createHttpBTransport({
      regulationUrl: 'https://b.example.test/search', evidenceUrl: 'https://b.example.test/evidence', fetcher, timeoutMs: 5,
    });
    await expect(createBClient({ mode: 'live', transport }).searchRegulations(request)).rejects.toMatchObject({ kind: 'timeout' });
  });
});
