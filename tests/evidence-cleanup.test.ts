import { env } from 'cloudflare:workers';
import { createScheduledController } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { deleteExpiredEvidence, readEvidenceFile, uploadEvidenceFiles } from '../src/shared/storage/evidence';

const bucket = (env as unknown as { EVIDENCE_BUCKET: R2Bucket }).EVIDENCE_BUCKET;
const created = new Date('2026-12-08T00:00:00.000Z');
const expires = new Date('2026-12-15T00:00:00.000Z');
let prefix: string;
let isolatedBucket: R2Bucket;

function pdf(): File {
  return new File(['%PDF-1.7\nsynthetic cleanup fixture\n%%EOF'], 'report.pdf', { type: 'application/pdf' });
}

// Keep cleanup tests isolated from other suites while exercising actual R2 metadata/list/delete.
beforeEach(() => {
  prefix = `cleanup-tests/${crypto.randomUUID()}/`;
  isolatedBucket = {
    put: (key: string, value: Parameters<R2Bucket['put']>[1], options?: R2PutOptions) =>
      bucket.put(prefix + key, value, options),
    get: (key: string) => bucket.get(prefix + key),
    head: (key: string) => bucket.head(prefix + key),
    list: async (options?: R2ListOptions) => {
      const page = await bucket.list({ ...options, prefix: prefix + (options?.prefix ?? '') });
      return { ...page, objects: page.objects.map(object => ({ ...object, key: object.key.slice(prefix.length) })) };
    },
    delete: (keys: string | string[]) =>
      bucket.delete(typeof keys === 'string' ? prefix + keys : keys.map(key => prefix + key)),
  } as unknown as R2Bucket;
});

afterEach(async () => {
  vi.restoreAllMocks();
  const remaining = await bucket.list({ prefix });
  if (remaining.objects.length > 0) await bucket.delete(remaining.objects.map(object => object.key));
});

describe('automatic evidence expiry cleanup', () => {
  it('uses the same expiry for PDFs and manifest and deletes all only at the expiry boundary', async () => {
    const saved = await uploadEvidenceFiles(isolatedBucket, [pdf(), pdf()], { now: created });
    const keys = saved.evidence_file_ids.map(id => `evidence/${saved.request_id}/${id}.pdf`);
    keys.push(`evidence/${saved.request_id}/manifest.json`);
    for (const key of keys) {
      expect((await isolatedBucket.head(key))?.customMetadata?.expiresAt).toBe(saved.expires_at);
    }

    expect(await deleteExpiredEvidence(isolatedBucket, new Date(expires.getTime() - 1)))
      .toMatchObject({ deleted: 0, skipped: 0 });
    const context = { requestId: saved.request_id, accessToken: saved.access_token };
    await expect(readEvidenceFile(isolatedBucket, saved.evidence_file_ids[0], context, expires))
      .rejects.toMatchObject({ status: 410 });

    expect(await deleteExpiredEvidence(isolatedBucket, expires)).toEqual({ scanned: 3, deleted: 3, skipped: 0 });
    for (const key of keys) expect(await isolatedBucket.head(key)).toBeNull();
    await expect(readEvidenceFile(isolatedBucket, saved.evidence_file_ids[0], context, expires))
      .rejects.toMatchObject({ status: 404 });
    expect((await deleteExpiredEvidence(isolatedBucket, expires)).deleted).toBe(0);
  });

  it('keeps upload-time retention when later submissions use a different retention setting', async () => {
    const short = await uploadEvidenceFiles(isolatedBucket, [pdf()], { now: created, retentionDays: 1 });
    const long = await uploadEvidenceFiles(isolatedBucket, [pdf()], { now: created, retentionDays: 30 });
    await worker.scheduled(createScheduledController({ scheduledTime: expires.getTime(), cron: '0 * * * *' }), {
      EVIDENCE_BUCKET: isolatedBucket, EVIDENCE_RETENTION_DAYS: '1',
    });
    expect(await isolatedBucket.head(`evidence/${short.request_id}/manifest.json`)).toBeNull();
    expect(await isolatedBucket.head(`evidence/${long.request_id}/manifest.json`)).not.toBeNull();
  });

  it('removes orphan PDFs from an upload whose write and rollback both failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failedUploadBucket = {
      put: async (key: string, value: Parameters<R2Bucket['put']>[1], options?: R2PutOptions) => {
        await isolatedBucket.put(key, value, options);
        throw new Error('synthetic ambiguous write');
      },
      delete: async () => { throw new Error('synthetic rollback outage'); },
    } as unknown as R2Bucket;
    await expect(uploadEvidenceFiles(failedUploadBucket, [pdf()], { now: created }))
      .rejects.toMatchObject({ status: 503 });
    expect((await isolatedBucket.list({ prefix: 'evidence/' })).objects).toHaveLength(1);
    expect(await deleteExpiredEvidence(isolatedBucket, expires)).toEqual({ scanned: 1, deleted: 1, skipped: 0 });
  });

  it('leaves unowned keys and missing, invalid, or noncanonical expiry metadata untouched', async () => {
    const requestId = crypto.randomUUID();
    const keys = [
      `evidence/${requestId}/notes.txt`,
      `evidence/not-a-request/${crypto.randomUUID()}.pdf`,
      `evidence/${requestId}/${crypto.randomUUID()}.pdf`,
      `evidence/${requestId}/${crypto.randomUUID()}.pdf`,
      `evidence/${requestId}/${crypto.randomUUID()}.pdf`,
    ];
    const expiryValues = [expires.toISOString(), expires.toISOString(), undefined, 'invalid', '2026-12-01'];
    for (let index = 0; index < keys.length; index++) {
      await isolatedBucket.put(keys[index], 'preserve', {
        customMetadata: expiryValues[index] === undefined ? {} : { expiresAt: expiryValues[index]! },
      });
    }
    const outsideKey = `other/${requestId}/manifest.json`;
    await isolatedBucket.put(outsideKey, 'preserve', { customMetadata: { expiresAt: expires.toISOString() } });

    expect(await deleteExpiredEvidence(isolatedBucket, expires)).toEqual({ scanned: 5, deleted: 0, skipped: 5 });
    for (const key of [...keys, outsideKey]) expect(await isolatedBucket.head(key)).not.toBeNull();
  });

  it('follows every list cursor, including short and empty pages, and caps delete batches at 1000', async () => {
    const objects = Array.from({ length: 1001 }, () => ({
      key: `evidence/${crypto.randomUUID()}/${crypto.randomUUID()}.pdf`,
      customMetadata: { expiresAt: expires.toISOString() },
    }));
    const list = vi.fn()
      .mockResolvedValueOnce({ objects: objects.slice(0, 1000), truncated: true, cursor: 'page2' })
      .mockResolvedValueOnce({ objects: [], truncated: true, cursor: 'page3' })
      .mockResolvedValueOnce({ objects: objects.slice(1000), truncated: false });
    const deleteObjects = vi.fn().mockResolvedValue(undefined);
    const pagedBucket = { list, delete: deleteObjects } as unknown as R2Bucket;

    expect(await deleteExpiredEvidence(pagedBucket, expires)).toEqual({ scanned: 1001, deleted: 1001, skipped: 0 });
    expect(list).toHaveBeenNthCalledWith(1, {
      prefix: 'evidence/', limit: 1000, cursor: undefined, include: ['customMetadata'],
    });
    expect(list.mock.calls.map(([options]) => options.cursor)).toEqual([undefined, 'page2', 'page3']);
    expect(deleteObjects.mock.calls.map(([keys]) => keys.length)).toEqual([1000, 1]);
  });

  it('continues actual R2 pagination after deleting objects from an earlier page', async () => {
    await uploadEvidenceFiles(isolatedBucket, [pdf(), pdf(), pdf(), pdf()], { now: created });
    const pagedBucket = {
      list: (options: R2ListOptions) => isolatedBucket.list({ ...options, limit: 1 }),
      delete: isolatedBucket.delete,
    } as unknown as R2Bucket;
    expect(await deleteExpiredEvidence(pagedBucket, expires)).toEqual({ scanned: 5, deleted: 5, skipped: 0 });
    expect((await isolatedBucket.list({ prefix: 'evidence/' })).objects).toHaveLength(0);
  });

  it.each(['list', 'delete'])('reports a failed %s safely and retries remaining objects on the next run', async (operation) => {
    const saved = await uploadEvidenceFiles(isolatedBucket, [pdf()], { now: created });
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failingBucket = {
      list: operation === 'list' ? async () => { throw new Error('private storage details'); } : isolatedBucket.list,
      delete: async (keys: string[]) => {
        // An unsuccessful response can follow a partially completed physical deletion.
        await isolatedBucket.delete(keys.slice(0, 1));
        throw new Error('private storage details');
      },
    } as unknown as R2Bucket;
    const controller = createScheduledController({ scheduledTime: expires.getTime(), cron: '0 * * * *' });
    await expect(worker.scheduled(controller, { EVIDENCE_BUCKET: failingBucket }))
      .rejects.toThrow('EVIDENCE_CLEANUP_FAILED');
    expect(errorLog).toHaveBeenCalledExactlyOnceWith('EVIDENCE_CLEANUP_FAILED');
    expect(await isolatedBucket.head(`evidence/${saved.request_id}/manifest.json`)).not.toBeNull();

    await worker.scheduled(controller, { EVIDENCE_BUCKET: isolatedBucket });
    expect(await isolatedBucket.head(`evidence/${saved.request_id}/manifest.json`)).toBeNull();
  });

  it('refuses an invalid cleanup time before reading or deleting storage', async () => {
    const list = vi.fn();
    const deleteObjects = vi.fn();
    await expect(deleteExpiredEvidence({ list, delete: deleteObjects } as unknown as R2Bucket, new Date('invalid')))
      .rejects.toMatchObject({ code: 'INVALID_CLEANUP_TIME' });
    expect(list).not.toHaveBeenCalled();
    expect(deleteObjects).not.toHaveBeenCalled();
  });
});
