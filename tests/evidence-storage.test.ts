import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_FILE_BYTES,
  readEvidenceFile,
  uploadEvidenceFiles,
} from '../src/shared/storage/evidence';

const bucket = (env as unknown as { EVIDENCE_BUCKET: R2Bucket }).EVIDENCE_BUCKET;
const pdfText = '%PDF-1.7\n% synthetic storage fixture — no report claims\n%%EOF\n';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const cleanupPrefixes: string[] = [];

function pdf(name = '시험보고서.pdf', content: string | Uint8Array = pdfText): File {
  return new File([content], name, { type: 'application/pdf' });
}

async function upload(files: File[] = [pdf()], options?: { retentionDays?: number; now?: Date }) {
  const result = await uploadEvidenceFiles(bucket, files, options);
  cleanupPrefixes.push(`evidence/${result.request_id}/`);
  return result;
}

afterEach(async () => {
  for (const prefix of cleanupPrefixes.splice(0)) {
    const objects = await bucket.list({ prefix });
    if (objects.objects.length) await bucket.delete(objects.objects.map((object) => object.key));
  }
});

describe('evidence storage', () => {
  it('persists UUID mappings and returns exactly the uploaded PDF bytes without in-memory submission state', async () => {
    const files = [pdf('동일이름.pdf'), pdf('동일이름.pdf', '%PDF-2.0\nsecond file\n%%EOF')];
    const saved = await upload(files);

    expect(saved.request_id).toMatch(uuidV4);
    expect(saved.evidence_file_ids).toHaveLength(2);
    expect(new Set(saved.evidence_file_ids).size).toBe(2);
    for (const id of saved.evidence_file_ids) expect(id).toMatch(uuidV4);
    expect(saved.files).toEqual(files.map((file, index) => ({
      file_id: saved.evidence_file_ids[index], name: file.name, size_bytes: file.size,
    })));

    const manifest = await bucket.get(`evidence/${saved.request_id}/manifest.json`);
    expect(manifest).not.toBeNull();
    const manifestText = await manifest!.text();
    expect(manifestText).toContain(saved.evidence_file_ids[0]);
    expect(manifestText).not.toContain(saved.access_token);

    // A new call reads only persisted R2 data and the returned request context.
    for (let index = 0; index < files.length; index++) {
      const bytes = await readEvidenceFile(bucket, saved.evidence_file_ids[index], {
        requestId: saved.request_id, accessToken: saved.access_token,
      });
      expect(new Uint8Array(bytes)).toEqual(new Uint8Array(await files[index].arrayBuffer()));
    }
  });

  it('accepts four PDFs and the exact per-file size boundary', async () => {
    const bytes = new Uint8Array(MAX_FILE_BYTES);
    bytes.set(new TextEncoder().encode('%PDF-1.7\n'));
    const saved = await upload([pdf('large.pdf', bytes), pdf('2.pdf'), pdf('3.pdf'), pdf('4.pdf')]);
    expect(saved.evidence_file_ids).toHaveLength(4);
    const restored = await readEvidenceFile(bucket, saved.evidence_file_ids[0], {
      requestId: saved.request_id, accessToken: saved.access_token,
    });
    expect(restored.byteLength).toBe(MAX_FILE_BYTES);
    expect(new Uint8Array(await crypto.subtle.digest('SHA-256', restored)))
      .toEqual(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  });

  it.each([
    ['zero files', () => []],
    ['five files', () => Array.from({ length: 5 }, (_, index) => pdf(`${index}.pdf`))],
    ['empty PDF', () => [pdf('empty.pdf', '')]],
    ['oversize PDF', () => [pdf('large.pdf', new Uint8Array(MAX_FILE_BYTES + 1))]],
    ['wrong extension', () => [pdf('report.txt')]],
    ['wrong media type', () => [new File([pdfText], 'report.pdf', { type: 'text/plain' })]],
    ['non-PDF bytes', () => [pdf('pretend.pdf', 'not a PDF')]],
    ['invalid second file', () => [pdf(), pdf('invalid.pdf', 'not a PDF')]],
  ])('rejects %s before storing any object', async (_name, makeFiles) => {
    const put = vi.fn();
    const noWriteBucket = { put } as unknown as R2Bucket;
    await expect(uploadEvidenceFiles(noWriteBucket, makeFiles())).rejects.toMatchObject({ status: expect.any(Number) });
    expect(put).not.toHaveBeenCalled();
  });

  it('does not let UUID knowledge or another submission token authorize access', async () => {
    const first = await upload();
    const second = await upload();
    await expect(readEvidenceFile(bucket, first.evidence_file_ids[0], {
      requestId: first.request_id, accessToken: second.access_token,
    })).rejects.toMatchObject({ status: 403 });
    await expect(readEvidenceFile(bucket, first.evidence_file_ids[0], {
      requestId: second.request_id, accessToken: second.access_token,
    })).rejects.toMatchObject({ status: 404 });
    await expect(readEvidenceFile(bucket, crypto.randomUUID(), {
      requestId: first.request_id, accessToken: first.access_token,
    })).rejects.toMatchObject({ status: 404 });
    await expect(readEvidenceFile(bucket, first.evidence_file_ids[0], {
      requestId: crypto.randomUUID(), accessToken: first.access_token,
    })).rejects.toMatchObject({ status: 404 });
  });

  it('denies at the exact expiry instant even while the PDF remains in R2', async () => {
    const created = new Date('2026-12-08T00:00:00.000Z');
    const saved = await upload([pdf()], { now: created, retentionDays: 1 });
    expect(saved.expires_at).toBe('2026-12-09T00:00:00.000Z');
    const context = { requestId: saved.request_id, accessToken: saved.access_token };
    await expect(readEvidenceFile(bucket, saved.evidence_file_ids[0], context,
      new Date('2026-12-08T23:59:59.999Z'))).resolves.toBeInstanceOf(ArrayBuffer);
    await expect(readEvidenceFile(bucket, saved.evidence_file_ids[0], context,
      new Date(saved.expires_at))).rejects.toMatchObject({ status: 410 });
    expect(await bucket.head(`evidence/${saved.request_id}/${saved.evidence_file_ids[0]}.pdf`)).not.toBeNull();
  });

  it.each([0, -1, 31, 1.5, Number.NaN])('rejects invalid retention %s before writing', async (retentionDays) => {
    const put = vi.fn();
    await expect(uploadEvidenceFiles({ put } as unknown as R2Bucket, [pdf()], { retentionDays })).rejects.toBeDefined();
    expect(put).not.toHaveBeenCalled();
  });

  it.each(['second PDF', 'manifest'])('rolls back a failed %s write and does not publish a usable submission', async (failure) => {
    let attempts = 0;
    const attemptedKeys: string[] = [];
    const faultyBucket = {
      put: async (key: string, value: Parameters<R2Bucket['put']>[1], options?: R2PutOptions) => {
        attemptedKeys.push(key);
        cleanupPrefixes.push(key.slice(0, key.lastIndexOf('/') + 1));
        attempts++;
        // Simulate an ambiguous write: R2 accepted the object, then the connection failed.
        const stored = await bucket.put(key, value, options);
        if ((failure === 'second PDF' && attempts === 2) ||
            (failure === 'manifest' && key.endsWith('/manifest.json'))) {
          throw new Error('synthetic storage outage');
        }
        return stored;
      },
      delete: bucket.delete.bind(bucket),
    } as unknown as R2Bucket;

    await expect(uploadEvidenceFiles(faultyBucket, [pdf('one.pdf'), pdf('two.pdf')]))
      .rejects.toMatchObject({ status: 503 });
    expect(attemptedKeys.length).toBeGreaterThanOrEqual(2);
    for (const key of attemptedKeys) expect(await bucket.head(key)).toBeNull();
  });

  it('keeps storage outages distinct from a missing file', async () => {
    const failingBucket = {
      get: async () => { throw new Error('synthetic R2 outage'); },
    } as unknown as R2Bucket;
    await expect(readEvidenceFile(failingBucket, crypto.randomUUID(), {
      requestId: crypto.randomUUID(), accessToken: 'a'.repeat(64),
    })).rejects.toMatchObject({ status: 503 });
  });
});
