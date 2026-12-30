import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@generated/prisma/client';

// The four places that delete a user's rows must clean up the details, and must still
// succeed when that cleanup fails.

const ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const user = { id: 'user-1', email: 'me@example.com' };

const { db, commit, itemRemove, revalidateTag, deleteUnreferencedDetails } = vi.hoisted(() => ({
  db: {
    plaidAccount: { findFirst: vi.fn(), deleteMany: vi.fn() },
    report: { delete: vi.fn(), findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
  commit: vi.fn(),
  itemRemove: vi.fn(),
  revalidateTag: vi.fn(),
  deleteUnreferencedDetails: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidateTag }));
vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({ getAuthorizedSessionUser: async () => user }));
vi.mock('@lib/auth/requireMobileUser', () => ({ requireMobileUser: async () => ({ ok: true, user }) }));
vi.mock('@lib/crypto/decryptSecret', () => ({ decryptSecret: (value: string) => value }));
vi.mock('@lib/plaid', () => ({ plaidClient: { itemRemove } }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: db }));
vi.mock('@lib/reports/saveApprovedReport', () => ({ saveApprovedReport: async () => true }));
vi.mock('@lib/reports/saveOpenReport', () => ({ saveOpenReport: async () => true }));
vi.mock('./cleanup', () => ({ deleteUnreferencedDetails }));

import { DELETE as mobileRemove } from '@api/mobile/plaid/connections/[id]/route';
import { removeAccountAction } from 'app/accounts/actions';
import { deleteReport, updateReport } from '@lib/prisma/prismaFunctions';

const saveReport = (status: 'APPROVED' | 'DRAFT') => {
  db.report.findUnique.mockResolvedValue({ userId: 'user-1', status, reportType: 'MONTHLY', month: 11, year: 2025 });
  const loaded = { status, updatedAt: '2025-12-08T10:20:30.120Z', rows: [] };
  return updateReport(db as unknown as PrismaClient, [], ID, 'November 2025', user.email, loaded);
};

const sites = [
  {
    name: 'mobile connection removal',
    run: async () =>
      (await mobileRemove(new Request('http://localhost/'), { params: Promise.resolve({ id: ID }) })).json(),
    remove: db.plaidAccount.deleteMany,
  },
  {
    name: 'web connection removal',
    run: () => removeAccountAction(ID),
    remove: db.plaidAccount.deleteMany,
  },
  {
    name: 'report deletion',
    run: () => deleteReport(db as unknown as PrismaClient, ID, user.email),
    remove: db.report.delete,
  },
  {
    name: 'approved report save',
    run: () => saveReport('APPROVED'),
    remove: commit,
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.plaidAccount.findFirst.mockResolvedValue({ id: ID, accessToken: 'token' });
  db.report.delete.mockResolvedValue({ userId: 'user-1' });
  db.user.findUnique.mockResolvedValue({ id: 'user-1' });
  db.$transaction.mockImplementation(async (work: (tx: unknown) => Promise<void>) => {
    await work({});
    await commit();
  });
  itemRemove.mockResolvedValue({ data: { request_id: 'r' } });
  deleteUnreferencedDetails.mockResolvedValue(undefined);
});

describe.each(sites)('$name', ({ run, remove }) => {
  it('cleans up after the delete', async () => {
    expect(await run()).toMatchObject({ success: true });

    expect(deleteUnreferencedDetails).toHaveBeenCalledExactlyOnceWith('user-1');
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(deleteUnreferencedDetails.mock.invocationCallOrder[0]);
  });

  it('still succeeds when the cleanup fails, and logs whose it was', async () => {
    deleteUnreferencedDetails.mockRejectedValue(new Error('down'));

    expect(await run()).toMatchObject({ success: true });
    expect(remove).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('details cleanup failed'),
      'user-1',
      ID,
      new Error('down')
    );
  });

  it('keeps the details when the delete fails', async () => {
    remove.mockRejectedValue(new Error('down'));

    expect(await run()).toMatchObject({ success: false });
    expect(deleteUnreferencedDetails).not.toHaveBeenCalled();
  });
});

describe.each(sites.slice(0, 2))('$name', ({ run, remove }) => {
  it('adds nothing between the Plaid removal, the delete and the cache refresh', async () => {
    await run();

    const order = [itemRemove, remove, revalidateTag, deleteUnreferencedDetails].map(
      (fn) => fn.mock.invocationCallOrder[0]
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('open report save', () => {
  it('leaves the details alone, because it deletes no rows', async () => {
    expect(await saveReport('DRAFT')).toMatchObject({ success: true });

    expect(commit).toHaveBeenCalledOnce();
    expect(deleteUnreferencedDetails).not.toHaveBeenCalled();
  });
});
