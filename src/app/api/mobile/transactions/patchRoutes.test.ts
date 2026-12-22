import { beforeEach, describe, expect, it, vi } from 'vitest';

const { report, synced, frozen } = vi.hoisted(() => ({
  report: { updateMany: vi.fn(), findFirst: vi.fn() },
  synced: { findUnique: vi.fn(), update: vi.fn() },
  frozen: { findUnique: vi.fn(), update: vi.fn() },
}));

vi.mock('@lib/auth/requireMobileUser', () => ({
  requireMobileUser: async () => ({ ok: true, user: { id: 'user-1', email: 'me@example.com' } }),
}));
vi.mock('@lib/prisma/prismaClient', () => ({
  default: {
    syncedTransaction: synced,
    transaction: frozen,
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({ report, transaction: frozen, syncedTransaction: synced }),
  },
}));
vi.mock('@lib/reports/draftReport', () => ({ upsertCurrentMonthDraftReport: vi.fn() }));
vi.mock('@lib/reports/recomputeFrozenReportTotals', () => ({ recomputeFrozenReportTotals: vi.fn() }));
vi.mock('@lib/notifications/thresholdCheck', () => ({ checkThresholdsAndNotify: vi.fn() }));
vi.mock('@lib/ai/correction-lookup/propagateCorrection', () => ({ propagateCorrections: vi.fn() }));

import { PATCH as patchFrozen } from './frozen/[id]/route';
import { PATCH as patchSynced } from './synced/[id]/route';

const ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';

describe.each([
  ['synced', patchSynced, synced],
  ['frozen', patchFrozen, frozen],
])('PATCH mobile %s transaction', (_name, PATCH, table) => {
  const patch = (id: string) =>
    PATCH(new Request('http://localhost/', { method: 'PATCH', body: JSON.stringify({ notes: 'hi' }) }), {
      params: Promise.resolve({ id }),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    report.updateMany.mockResolvedValue({ count: 1 });
  });

  it('writes with the user id in the where clause and keeps the response shape', async () => {
    table.findUnique.mockResolvedValue({ userId: 'user-1', reportId: 'report-1', date: '2026-11-05' });

    const response = await patch(ID);

    expect(await response.json()).toEqual({ success: true, response: { id: ID } });
    expect(table.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: ID, userId: 'user-1' },
      data: { notes: 'hi' },
    });
    // Lock order: the report row first.
    expect(report.updateMany.mock.invocationCallOrder[0]).toBeLessThan(table.update.mock.invocationCallOrder[0]);
    expect(report.updateMany.mock.calls[0][0].where).toMatchObject({ userId: 'user-1' });
  });

  it('rejects a malformed id without querying', async () => {
    const response = await patch('nope');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, error: 'Invalid id' });
    expect(table.findUnique).not.toHaveBeenCalled();
  });

  it('does not write a row of another user', async () => {
    table.findUnique.mockResolvedValue({ userId: 'user-2', reportId: 'report-1' });

    expect((await patch(ID)).status).toBe(403);
    expect(table.update).not.toHaveBeenCalled();
  });
});

describe('PATCH mobile synced transaction, month without an open report', () => {
  const patch = () =>
    patchSynced(new Request('http://localhost/', { method: 'PATCH', body: JSON.stringify({ notes: 'hi' }) }), {
      params: Promise.resolve({ id: ID }),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    synced.findUnique.mockResolvedValue({ userId: 'user-1', date: '2026-11-05' });
    report.updateMany.mockResolvedValue({ count: 0 });
  });

  it('answers 409 REPORT_APPROVED and writes nothing when the month is approved', async () => {
    report.findFirst.mockResolvedValue({ id: 'report-1' });

    const response = await patch();

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      success: false,
      error: 'The report for this month is already approved',
      code: 'REPORT_APPROVED',
    });
    expect(report.findFirst.mock.calls[0][0].where).toMatchObject({
      userId: 'user-1',
      year: 2026,
      month: 11,
      status: 'APPROVED',
    });
    expect(synced.update).not.toHaveBeenCalled();
  });

  it('still saves when the month has no report', async () => {
    report.findFirst.mockResolvedValue(null);

    expect((await patch()).status).toBe(200);
    expect(synced.update).toHaveBeenCalledOnce();
  });
});
