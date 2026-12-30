import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from 'plaid/legacy';
import { mapTransactionDetail } from './mapTransactionDetail';
import { refillDetailsForAccount } from './refill';

const { db, transactionsGet, deleteUnreferencedDetails } = vi.hoisted(() => {
  const model = () => ({
    findMany: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  });
  return {
    db: {
      syncedTransaction: model(),
      transaction: model(),
      plaidCursor: model(),
      plaidTransactionDetail: model(),
    },
    transactionsGet: vi.fn(),
    deleteUnreferencedDetails: vi.fn(),
  };
});

vi.mock('@lib/crypto/decryptSecret', () => ({ decryptSecret: (value: string) => `decrypted-${value}` }));
vi.mock('@lib/plaid', () => ({ plaidClient: { transactionsGet } }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: db }));
vi.mock('./cleanup', () => ({ deleteUnreferencedDetails }));

const account = { id: 'card', userId: 'user-1', accessToken: 'token' };
const row = (transaction_id: string, date = '2026-12-10') => ({ transaction_id, date });
const plaidTransaction = (transaction_id: string): Transaction =>
  ({ transaction_id, account_id: 'a', name: 'Shop', amount: 5, date: '2026-12-10', website: 'shop.test' }) as Transaction;

const saved = ({
  synced = [],
  reports = [],
  details = [],
}: {
  synced?: ReturnType<typeof row>[];
  reports?: ReturnType<typeof row>[];
  details?: string[];
}) => {
  db.syncedTransaction.findMany.mockResolvedValue(synced);
  db.transaction.findMany.mockResolvedValue(reports);
  db.plaidTransactionDetail.findMany.mockResolvedValue(details.map((transaction_id) => ({ transaction_id })));
};
const plaidReturns = (...ids: string[]) =>
  transactionsGet.mockResolvedValue({
    data: { transactions: ids.map(plaidTransaction), total_transactions: ids.length, request_id: 'r' },
  });

// Every write method called, on any model.
const writes = () =>
  Object.entries(db).flatMap(([name, model]) =>
    Object.entries(model)
      .filter(([method, fn]) => method !== 'findMany' && fn.mock.calls.length > 0)
      .map(([method]) => `${name}.${method}`)
  );

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-29T12:00:00Z') });
  vi.resetAllMocks();
  db.plaidTransactionDetail.createMany.mockImplementation(async ({ data }) => ({ count: data.length }));
  deleteUnreferencedDetails.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('refillDetailsForAccount', () => {
  it('reads only the rows of this user, and the synced rows of this connection', async () => {
    saved({ synced: [row('s1')] });
    plaidReturns('s1');

    await refillDetailsForAccount(account, { dryRun: true });

    const select = { transaction_id: true, date: true };
    expect(db.syncedTransaction.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { plaidAccountId: 'card', userId: 'user-1' },
      select,
    });
    expect(db.transaction.findMany).toHaveBeenCalledExactlyOnceWith({ where: { userId: 'user-1' }, select });
    expect(db.plaidTransactionDetail.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1' },
      select: { transaction_id: true },
    });
  });

  it('asks Plaid for the padded dates the candidates span, leaving out dates typed by hand', async () => {
    saved({
      synced: [row('s1', '2026-11-05'), row('done', '2020-01-01')],
      reports: [row('r1', '2026-12-15'), row('r2', '2026-10-02'), row('csv', '12/05/2026'), row('hand', '')],
      details: ['done'],
    });
    plaidReturns('s1');

    await refillDetailsForAccount(account, { dryRun: true });

    expect(transactionsGet).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        access_token: 'decrypted-token',
        start_date: '2026-09-25',
        end_date: '2026-12-22',
      })
    );
  });

  it('a dry run writes nothing and reports what would be written', async () => {
    saved({ synced: [row('s1'), row('s2'), row('done')], reports: [row('s1'), row('r1'), row('r1')], details: ['done'] });
    plaidReturns('s1', 'done', 'r1', 'unknown');

    expect(await refillDetailsForAccount(account, { dryRun: true })).toEqual({
      dryRun: true,
      syncedFilled: 1,
      syncedCandidates: 2,
      reportCandidates: 1,
      plaidReturned: 4,
      plaidKnown: 3,
      syncedMatched: 1,
      reportMatched: 1,
      written: 0,
      filled: expect.objectContaining({ website: 2, logo: 0 }),
    });
    expect(writes()).toEqual([]);
    expect(deleteUnreferencedDetails).not.toHaveBeenCalled();
  });

  it('writes one detail row per match, and nothing else', async () => {
    saved({ synced: [row('s1'), row('done')], reports: [row('r1')], details: ['done'] });
    plaidReturns('s1', 'done', 'r1', 'unknown');

    const result = await refillDetailsForAccount(account, { dryRun: false });

    expect(result).toMatchObject({ dryRun: false, syncedMatched: 1, reportMatched: 1, written: 2 });
    expect(db.plaidTransactionDetail.createMany).toHaveBeenCalledExactlyOnceWith({
      data: ['s1', 'r1'].map((id) => ({ ...mapTransactionDetail(plaidTransaction(id)), userId: 'user-1' })),
      skipDuplicates: true,
    });
    expect(writes()).toEqual(['plaidTransactionDetail.createMany']);
  });

  it('reports the rows really inserted when a sync filled some in between', async () => {
    saved({ synced: [row('s1'), row('s2')] });
    plaidReturns('s1', 's2');
    db.plaidTransactionDetail.createMany.mockResolvedValue({ count: 1 });

    expect(await refillDetailsForAccount(account, { dryRun: false })).toMatchObject({ syncedMatched: 2, written: 1 });
  });

  it('writes in chunks of 500', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `s${i}`);
    saved({ synced: ids.map((id) => row(id)) });
    plaidReturns(...ids);

    expect((await refillDetailsForAccount(account, { dryRun: false })).written).toBe(501);
    expect(db.plaidTransactionDetail.createMany.mock.calls.map(([{ data }]) => data.length)).toEqual([500, 1]);
  });

  it.each([
    ['there are no rows', {}, 0],
    ['everything is filled', { synced: [row('s1'), row('s2')], reports: [row('r1')], details: ['s1', 's2', 'r1'] }, 2],
  ])('writes nothing and does not ask Plaid when %s', async (_name, rows, syncedFilled) => {
    saved(rows);

    expect(await refillDetailsForAccount(account, { dryRun: false })).toMatchObject({
      syncedFilled,
      syncedCandidates: 0,
      reportCandidates: 0,
      plaidReturned: 0,
      plaidKnown: 0,
      syncedMatched: 0,
      reportMatched: 0,
      written: 0,
      filled: { logo: 0, website: 0 },
    });
    expect(transactionsGet).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it('does not ask Plaid when no candidate has a usable date', async () => {
    saved({ reports: [row('csv', '12/05/2026')] });

    expect(await refillDetailsForAccount(account, { dryRun: true })).toMatchObject({ reportCandidates: 1, plaidReturned: 0 });
    expect(transactionsGet).not.toHaveBeenCalled();
  });

  it('does not ask Plaid when every candidate is dated in the future', async () => {
    saved({ reports: [row('hand', '2027-06-01')] });

    expect(await refillDetailsForAccount(account, { dryRun: true })).toMatchObject({ reportCandidates: 1, plaidReturned: 0 });
    expect(transactionsGet).not.toHaveBeenCalled();
  });

  it('fails when a chunk cannot be written, also after an earlier one was', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `s${i}`);
    saved({ synced: ids.map((id) => row(id)) });
    plaidReturns(...ids);
    db.plaidTransactionDetail.createMany
      .mockResolvedValueOnce({ count: 500 })
      .mockRejectedValueOnce(new Error('database down'));

    await expect(refillDetailsForAccount(account, { dryRun: false })).rejects.toThrow('database down');
    expect(deleteUnreferencedDetails).toHaveBeenCalledExactlyOnceWith('user-1');
  });

  it('cleans up after the last write, in case a transaction was deleted while Plaid answered', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `s${i}`);
    saved({ synced: ids.map((id) => row(id)) });
    plaidReturns(...ids);

    await refillDetailsForAccount(account, { dryRun: false });

    expect(deleteUnreferencedDetails).toHaveBeenCalledExactlyOnceWith('user-1');
    const lastWrite = db.plaidTransactionDetail.createMany.mock.invocationCallOrder[1];
    expect(lastWrite).toBeLessThan(deleteUnreferencedDetails.mock.invocationCallOrder[0]);
  });

  it('still succeeds when the cleanup fails, and logs it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    saved({ synced: [row('s1')] });
    plaidReturns('s1');
    deleteUnreferencedDetails.mockRejectedValue(new Error('down'));

    expect((await refillDetailsForAccount(account, { dryRun: false })).written).toBe(1);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('details cleanup failed'),
      'user-1',
      new Error('down')
    );
  });

  it('writes nothing when Plaid fails', async () => {
    saved({ synced: [row('s1')] });
    transactionsGet.mockRejectedValue(new Error('down'));

    await expect(refillDetailsForAccount(account, { dryRun: false })).rejects.toThrow('down');
    expect(writes()).toEqual([]);
  });
});
