import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, db, transactionsGet } = vi.hoisted(() => ({
  getUser: vi.fn(),
  db: { plaidAccount: { findMany: vi.fn() }, syncedTransaction: { findMany: vi.fn() } },
  transactionsGet: vi.fn(),
}));

vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({ getAuthorizedSessionUser: getUser }));
vi.mock('@lib/crypto/decryptSecret', () => ({ decryptSecret: (value: string) => value }));
vi.mock('@lib/plaid', () => ({ plaidClient: { transactionsGet } }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: db }));

import { GET } from './route';

const purchase = { plaidAccountId: 'card', account_id: 'a', name: 'Shop', amount: 5, date: '2026-12-01' };
const [t1, t2] = [
  { ...purchase, transaction_id: 't1', pending_transaction_id: 'p1', createdAt: new Date('2026-12-01') },
  { ...purchase, transaction_id: 't2', pending_transaction_id: null, createdAt: new Date('2026-12-15') },
];
const page = (transactionIds: string[], total: number) => ({
  data: {
    transactions: transactionIds.map((transaction_id) => ({ transaction_id })),
    total_transactions: total,
    request_id: `request-${transactionIds}`,
    item: { item_id: 'plaid-item', institution_id: 'ins_1' },
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ id: 'user-1' });
  db.plaidAccount.findMany.mockResolvedValue([
    { id: 'bank', institutionName: 'Bank', accessToken: 'secret-1' },
    { id: 'card', institutionName: 'Card', accessToken: 'secret-2' },
  ]);
  db.syncedTransaction.findMany.mockResolvedValue([t1, t2]);
});

describe('duplicate check', () => {
  it('refuses signed-out callers', async () => {
    getUser.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect(db.syncedTransaction.findMany).not.toHaveBeenCalled();
  });

  it('reads every page, only for the user and the connections with duplicates', async () => {
    transactionsGet.mockResolvedValueOnce(page(['t1'], 2)).mockResolvedValueOnce(page(['t2'], 2));

    const body = await (await GET()).json();

    expect(body.connections).toMatchObject([
      { institutionName: 'Bank', pairsFound: 0, pairs: [] },
      { institutionName: 'Card', pairsFound: 1, pairsCountedTwice: 1, error: null, pairs: [{ verdict: 'both' }] },
    ]);
    expect(body.connections[1].source).toMatchObject({
      itemId: 'plaid-item',
      institutionId: 'ins_1',
      requestIds: ['request-t1', 'request-t2'],
    });
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(transactionsGet.mock.calls.map(([args]) => [args.access_token, args.options.offset])).toEqual([
      ['secret-2', 0],
      ['secret-2', 1],
    ]);
    for (const model of [db.plaidAccount, db.syncedTransaction]) {
      expect(model.findMany.mock.calls[0][0].where.userId).toBe('user-1');
    }
  });

  it('still lists a pair whose late copy is hidden, as not counted twice', async () => {
    db.syncedTransaction.findMany.mockResolvedValue([t1, { ...t2, userSoftDeleted: true }]);
    transactionsGet.mockResolvedValueOnce(page(['t1', 't2'], 2));

    const { connections } = await (await GET()).json();
    expect(connections[1]).toMatchObject({
      pairsFound: 1,
      pairsCountedTwice: 0,
      pairsHidden: 1,
      pairs: [{ countedTwice: false, original: { hidden: false }, lateCopy: { hidden: true } }],
    });
  });

  it.each([
    ['a card payment', {}, 0],
    ['a card payment the user gave a category', { categorySource: 'user' }, 1],
  ])('counts %s like reports do', async (_name, extra, pairsCountedTwice) => {
    const payment = { category: ['Payment', 'Credit Card'], ...extra };
    db.syncedTransaction.findMany.mockResolvedValue([{ ...t1, ...payment }, { ...t2, ...payment }]);
    transactionsGet.mockResolvedValueOnce(page(['t1', 't2'], 2));

    const { connections } = await (await GET()).json();
    expect(connections[1]).toMatchObject({ pairsFound: 1, pairsCountedTwice, pairsHidden: 0 });
    expect(db.syncedTransaction.findMany.mock.calls[0][0].select).toMatchObject({ category: true, categorySource: true });
  });

  it('reports an error, not a missing copy, when the Plaid list is incomplete', async () => {
    transactionsGet.mockResolvedValueOnce(page(['t1'], 2)).mockResolvedValueOnce(page([], 2));

    const { connections } = await (await GET()).json();
    expect(connections[1]).toMatchObject({ pairsFound: 1, pairs: [] });
    expect(connections[1].error).toBeTruthy();
  });
});
