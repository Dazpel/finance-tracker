import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, categorizeForUser, upsertCurrentMonthDraftReport } = vi.hoisted(() => ({
  findMany: vi.fn(),
  categorizeForUser: vi.fn(),
  upsertCurrentMonthDraftReport: vi.fn(),
}));

vi.mock('@lib/prisma/prismaClient', () => ({ default: { syncedTransaction: { findMany } } }));
vi.mock('@lib/ai/categorizeForUser', () => ({
  categorizeForUser,
  emptySourceCounts: () => ({ lookup: 0, signal: 0, ai: 0, fallback: 0 }),
  MIN_TRANSACTION_DATE: '2026-04-01',
}));
vi.mock('@lib/reports/draftReport', () => ({ upsertCurrentMonthDraftReport }));
vi.mock('@lib/notifications/thresholdCheck', () => ({ checkThresholdsAndNotify: vi.fn() }));

import { POST } from './route';

const post = () =>
  POST(new Request('http://localhost/api', { method: 'POST', headers: { Authorization: 'Bearer cron' } }));

const result = (failed: number, counts: Partial<Record<'lookup' | 'signal' | 'ai' | 'fallback', number>> = {}) => {
  const bySource = { lookup: 0, signal: 0, ai: 0, fallback: 0, ...counts };
  const updated = Object.values(bySource).reduce((sum, n) => sum + n, 0);
  return { updated, failed, pendingCount: updated + failed, bySource };
};

describe('categorize-synced-transactions cron', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('CRON_SECRET', 'cron');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    findMany.mockResolvedValue([{ userId: 'user-1' }]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns 200 when nothing is pending', async () => {
    findMany.mockResolvedValue([]);
    expect((await post()).status).toBe(200);
  });

  it('returns 500 with the counts when every row failed', async () => {
    categorizeForUser.mockResolvedValue(result(3));
    const res = await post();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ processed: 0, failed: 3 });
  });

  it('returns 500 when only lookup and signal rows got through, and still refreshes the report', async () => {
    categorizeForUser.mockResolvedValue(result(3, { signal: 2 }));
    const res = await post();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ processed: 2, failed: 3 });
    expect(upsertCurrentMonthDraftReport).toHaveBeenCalledOnce();
  });

  it('returns 200 on a partial failure while the model still works', async () => {
    categorizeForUser.mockResolvedValue(result(40, { ai: 40 }));
    expect((await post()).status).toBe(200);
  });

  it('returns 200 when every row was resolved without the model', async () => {
    categorizeForUser.mockResolvedValue(result(0, { lookup: 2 }));
    expect((await post()).status).toBe(200);
  });
});
