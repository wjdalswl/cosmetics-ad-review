import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';

const bindings = env as unknown as {
  EVIDENCE_BUCKET: R2Bucket;
  UPLOAD_API_KEY: string;
  EVIDENCE_RETENTION_DAYS: string;
};
const uploadKey = 'synthetic-test-key-at-least-32-characters';
const pdfText = '%PDF-1.7\nsynthetic upload fixture\n%%EOF\n';
const cleanupPrefixes: string[] = [];

type UploadResponse = {
  request_id: string;
  evidence_file_ids: string[];
  access_token: string;
  expires_at: string;
};

function uploadRequest(authorization = `Bearer ${uploadKey}`, count = 1): Request {
  const form = new FormData();
  for (let index = 0; index < count; index++) {
    form.append('files', new File([pdfText], `시험보고서-${index}.pdf`, { type: 'application/pdf' }));
  }
  return new Request('https://example.test/api/evidence', {
    method: 'POST', body: form, headers: { Authorization: authorization },
  });
}

async function createSubmission(): Promise<UploadResponse> {
  const response = await worker.fetch(uploadRequest(), bindings);
  expect(response.status).toBe(201);
  const result = await response.json() as UploadResponse;
  cleanupPrefixes.push(`evidence/${result.request_id}/`);
  return result;
}

function readRequest(saved: UploadResponse, token = saved.access_token): Request {
  return new Request(`https://example.test/api/evidence/${saved.request_id}/${saved.evidence_file_ids[0]}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

afterEach(async () => {
  for (const prefix of cleanupPrefixes.splice(0)) {
    const objects = await bindings.EVIDENCE_BUCKET.list({ prefix });
    if (objects.objects.length) await bindings.EVIDENCE_BUCKET.delete(objects.objects.map((object) => object.key));
  }
});

describe('evidence HTTP boundary', () => {
  it('uploads a PDF and downloads identical bytes with a request-scoped token', async () => {
    const upload = await worker.fetch(uploadRequest(), bindings);
    expect(upload.status).toBe(201);
    expect(upload.headers.get('Cache-Control')).toContain('no-store');
    const saved = await upload.json() as UploadResponse;
    cleanupPrefixes.push(`evidence/${saved.request_id}/`);
    const read = await worker.fetch(readRequest(saved), bindings);
    expect(read.status).toBe(200);
    expect(read.headers.get('Content-Type')).toBe('application/pdf');
    expect(read.headers.get('Cache-Control')).toContain('no-store');
    expect(read.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await read.text()).toBe(pdfText);
  });

  it('accepts four 10 MiB PDFs through multipart parsing and preserves the downloaded bytes', async () => {
    const fileSize = 10 * 1024 * 1024;
    const chunkSize = 64 * 1024;
    const encoder = new TextEncoder();
    const header = encoder.encode('%PDF-1.7\n');
    const trailer = encoder.encode('\n%%EOF');
    const firstChunk = new Uint8Array(chunkSize);
    firstChunk.set(header);
    const middleChunk = new Uint8Array(chunkSize);
    const finalChunk = new Uint8Array(chunkSize);
    finalChunk.set(trailer, chunkSize - trailer.byteLength);
    let fileIndex = 0;
    let fileOffset = 0;
    let needsHeader = true;

    // Feed the HTTP body incrementally, as a client would, rather than retain a second
    // 40 MiB FormData copy inside the Worker test isolate before parsing starts.
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (fileIndex === 4) {
          controller.enqueue(encoder.encode('\r\n--maximum-batch--\r\n'));
          controller.close();
          return;
        }
        if (needsHeader) {
          controller.enqueue(encoder.encode(
            `${fileIndex === 0 ? '' : '\r\n'}--maximum-batch\r\n` +
            `Content-Disposition: form-data; name="files"; filename="report-${fileIndex}.pdf"\r\n` +
            'Content-Type: application/pdf\r\n\r\n',
          ));
          needsHeader = false;
          return;
        }
        controller.enqueue(fileOffset === 0 ? firstChunk :
          fileOffset === fileSize - chunkSize ? finalChunk : middleChunk);
        fileOffset += chunkSize;
        if (fileOffset === fileSize) {
          fileIndex++;
          fileOffset = 0;
          needsHeader = true;
        }
      },
    });
    const response = await worker.fetch(new Request('https://example.test/api/evidence', {
      method: 'POST', body,
      headers: {
        Authorization: `Bearer ${uploadKey}`,
        'Content-Type': 'multipart/form-data; boundary=maximum-batch',
      },
    }), bindings);
    expect(response.status).toBe(201);
    const saved = await response.json() as UploadResponse;
    cleanupPrefixes.push(`evidence/${saved.request_id}/`);
    expect(saved.evidence_file_ids).toHaveLength(4);
    expect(new Set(saved.evidence_file_ids).size).toBe(4);
    for (const fileId of saved.evidence_file_ids) {
      const stored = await bindings.EVIDENCE_BUCKET.head(`evidence/${saved.request_id}/${fileId}.pdf`);
      expect(stored?.size).toBe(fileSize);
    }

    const download = await worker.fetch(readRequest(saved), bindings);
    expect(download.status).toBe(200);
    const restored = await download.arrayBuffer();
    expect(restored.byteLength).toBe(fileSize);
    const expected = new Uint8Array(fileSize);
    expected.set(header);
    expected.set(trailer, fileSize - trailer.byteLength);
    expect(new Uint8Array(await crypto.subtle.digest('SHA-256', restored)))
      .toEqual(new Uint8Array(await crypto.subtle.digest('SHA-256', expected)));
  }, 20_000);

  it.each(['', 'Bearer wrong', 'Basic abc'])('blocks unauthorized uploads (%s) before R2 writes', async (authorization) => {
    const put = vi.fn();
    const response = await worker.fetch(uploadRequest(authorization), {
      ...bindings, EVIDENCE_BUCKET: { put } as unknown as R2Bucket,
    });
    expect([401, 403]).toContain(response.status);
    expect(put).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });

  it('fails closed when the upload secret has not been configured', async () => {
    const response = await worker.fetch(uploadRequest(), { ...bindings, UPLOAD_API_KEY: '' });
    expect(response.status).toBe(503);
  });

  it('does not accept the integration upload key as a PDF access token', async () => {
    const saved = await createSubmission();
    const response = await worker.fetch(readRequest(saved, uploadKey), bindings);
    expect([401, 403]).toContain(response.status);
    expect(response.headers.get('Content-Type')).not.toBe('application/pdf');
  });

  it('requires authentication for downloads even when both UUIDs are known', async () => {
    const saved = await createSubmission();
    const response = await worker.fetch(new Request(
      `https://example.test/api/evidence/${saved.request_id}/${saved.evidence_file_ids[0]}`,
    ), bindings);
    expect([401, 403]).toContain(response.status);
  });

  it.each([0, 5])('rejects an upload containing %s PDFs', async (count) => {
    const response = await worker.fetch(uploadRequest(`Bearer ${uploadKey}`, count), bindings);
    expect(response.status).toBe(400);
  });

  it('rejects text fields or unrecognized form fields instead of silently discarding them', async () => {
    const form = new FormData();
    form.append('files', 'not a file');
    form.append('request_id', crypto.randomUUID());
    const response = await worker.fetch(new Request('https://example.test/api/evidence', {
      method: 'POST', body: form, headers: { Authorization: `Bearer ${uploadKey}` },
    }), bindings);
    expect(response.status).toBe(400);
  });

  it('rejects malformed UUIDs before querying R2', async () => {
    const get = vi.fn();
    const response = await worker.fetch(new Request('https://example.test/api/evidence/not-a-uuid/not-a-file', {
      headers: { Authorization: `Bearer ${'a'.repeat(64)}` },
    }), { ...bindings, EVIDENCE_BUCKET: { get } as unknown as R2Bucket });
    expect(response.status).toBe(400);
    expect(get).not.toHaveBeenCalled();
  });

  it('caps a streamed multipart body without trusting Content-Length', async () => {
    const encoder = new TextEncoder();
    const chunk = new Uint8Array(1024 * 1024).fill(65);
    let sentChunks = 0;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(
          '--upload-boundary\r\nContent-Disposition: form-data; name="files"; filename="large.pdf"\r\n' +
          'Content-Type: application/pdf\r\n\r\n%PDF-1.7\n',
        ));
      },
      pull(controller) {
        if (sentChunks++ < 43) controller.enqueue(chunk);
        else {
          controller.enqueue(encoder.encode('\r\n--upload-boundary--\r\n'));
          controller.close();
        }
      },
    });
    const put = vi.fn();
    const response = await worker.fetch(new Request('https://example.test/api/evidence', {
      method: 'POST', body,
      headers: {
        Authorization: `Bearer ${uploadKey}`,
        'Content-Type': 'multipart/form-data; boundary=upload-boundary',
      },
    }), { ...bindings, EVIDENCE_BUCKET: { put } as unknown as R2Bucket });
    expect(response.status).toBe(413);
    expect(put).not.toHaveBeenCalled();
  });

  it('never returns file IDs when an upload cannot be persisted', async () => {
    const response = await worker.fetch(uploadRequest(), {
      ...bindings,
      EVIDENCE_BUCKET: {
        put: async () => { throw new Error('synthetic write outage'); },
        delete: async () => {},
      } as unknown as R2Bucket,
    });
    expect(response.status).toBe(503);
    const result = await response.json();
    expect(result).toMatchObject({ error: { code: expect.any(String), message: expect.any(String) } });
    expect(result).not.toHaveProperty('evidence_file_ids');
    expect(result).not.toHaveProperty('access_token');
  });

  it('reports a storage outage as an error without exposing its details or returning success', async () => {
    const saved = await createSubmission();
    const response = await worker.fetch(readRequest(saved), {
      ...bindings,
      EVIDENCE_BUCKET: { get: async () => { throw new Error('secret-source-details'); } } as unknown as R2Bucket,
    });
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).not.toContain('secret-source-details');
    expect(body).not.toContain(saved.access_token);
    expect(JSON.parse(body)).toMatchObject({ error: { code: expect.any(String), message: expect.any(String) } });
  });

  it('returns 405 for unsupported methods and 404 for unknown routes', async () => {
    expect((await worker.fetch(new Request('https://example.test/api/evidence', { method: 'DELETE' }), bindings)).status).toBe(405);
    expect((await worker.fetch(new Request('https://example.test/not-found'), bindings)).status).toBe(404);
  });
});
