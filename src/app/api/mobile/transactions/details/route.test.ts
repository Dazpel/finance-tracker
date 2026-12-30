import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireMobileUser, details, synced, reportRows } = vi.hoisted(() => ({
  requireMobileUser: vi.fn(),
  details: { findFirst: vi.fn(), findMany: vi.fn() },
  synced: { findFirst: vi.fn(), findMany: vi.fn() },
  reportRows: { findFirst: vi.fn() },
}));

vi.mock('@lib/auth/requireMobileUser', () => ({ requireMobileUser }));
vi.mock('@lib/prisma/prismaClient', () => ({
  default: { plaidTransactionDetail: details, syncedTransaction: synced, transaction: reportRows },
}));

import { GET } from './route';

const get = (query = '?transactionId=tx-1') =>
  GET(new Request(`http://localhost/api/mobile/transactions/details${query}`));

const DETAIL = {
  transaction_id: 'tx-1',
  merchant_name: 'Blue Bottle',
  merchant_entity_id: 'entity-1',
  authorized_date: '2026-11-30',
  authorized_datetime: null,
  datetime: null,
  location: null,
  counterparties: null,
};

const LIVE_ROW = {
  id: 'row-1',
  userId: 'user-1',
  transaction_id: 'tx-1',
  account_id: 'account-1',
  name: 'Blue Bottle',
  merchant_name: 'Blue Bottle',
  amount: 12,
  userAmountOverride: null,
  date: '2026-12-01',
  pending: false,
  pending_transaction_id: null,
  category: ['Food and Drink'],
  categorySource: null,
  userCategoryOverride: null,
  notes: null,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
};

const allQueries = () =>
  [details.findFirst, details.findMany, synced.findFirst, synced.findMany, reportRows.findFirst].flatMap(
    (query) => query.mock.calls.map(([args]) => args)
  );

beforeEach(() => {
  vi.resetAllMocks();
  requireMobileUser.mockResolvedValue({ ok: true, user: { id: 'user-1', email: 'me@example.com' } });
  details.findFirst.mockResolvedValue(null);
  details.findMany.mockResolvedValue([]);
  synced.findFirst.mockResolvedValue(null);
  synced.findMany.mockResolvedValue([]);
  reportRows.findFirst.mockResolvedValue(null);
});

describe('GET mobile transaction details', () => {
  it('returns the auth failure and makes no query', async () => {
    requireMobileUser.mockResolvedValue({
      ok: false,
      response: Response.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
    });

    expect((await get()).status).toBe(401);
    expect(allQueries()).toEqual([]);
  });

  it.each(['', '?transactionId=', `?transactionId=${'x'.repeat(201)}`])(
    'answers 400 to a missing, empty or too long id (%#)',
    async (query) => {
      const response = await get(query);

      expect(response.status).toBe(400);
      expect((await response.json()).success).toBe(false);
      expect(allQueries()).toEqual([]);
    }
  );

  it('returns the details of a transaction, without asking for the raw object', async () => {
    details.findFirst.mockResolvedValue(DETAIL);
    synced.findFirst.mockResolvedValue(LIVE_ROW);

    const response = await get();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      response: { merchantName: 'Blue Bottle', transaction: { id: 'row-1', accountId: 'account-1' } },
    });
    expect(details.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', transaction_id: 'tx-1' },
      omit: { raw: true },
    });
    expect(synced.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', transaction_id: 'tx-1' },
    });
  });

  it('finds the posted transaction from its pending id', async () => {
    const posted = { ...LIVE_ROW, transaction_id: 'posted-1', pending_transaction_id: 'tx-1' };
    details.findFirst.mockImplementation(async ({ where }) =>
      where.transaction_id === 'posted-1' ? { ...DETAIL, transaction_id: 'posted-1' } : null
    );
    synced.findFirst.mockResolvedValue(posted);

    const response = await get();

    expect(response.status).toBe(200);
    expect((await response.json()).response.transaction.transactionId).toBe('posted-1');
    expect(synced.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', pending_transaction_id: 'tx-1' },
    });
    expect(details.findFirst.mock.calls[1][0].where).toEqual({ userId: 'user-1', transaction_id: 'posted-1' });
  });

  describe('when the pending details were kept for a report and the transaction posted', () => {
    const posted = { ...LIVE_ROW, transaction_id: 'posted-1', pending_transaction_id: 'tx-1' };
    const storedDetails = (...rows: (typeof DETAIL)[]) =>
      details.findFirst.mockImplementation(
        async ({ where }) => rows.find((row) => row.transaction_id === where.transaction_id) ?? null
      );

    beforeEach(() => {
      synced.findFirst.mockImplementation(async ({ where }) =>
        where.pending_transaction_id === 'tx-1' ? posted : null
      );
    });

    it('returns the posted row and its details', async () => {
      storedDetails(DETAIL, { ...DETAIL, transaction_id: 'posted-1', merchant_name: 'Posted name' });

      const { response } = await (await get()).json();

      expect(response).toMatchObject({ merchantName: 'Posted name', transaction: { transactionId: 'posted-1' } });
      expect(allQueries().every(({ where }) => where.userId === 'user-1')).toBe(true);
    });

    it('returns the pending details with the posted row when that one has none', async () => {
      storedDetails(DETAIL);

      const { response } = await (await get()).json();

      expect(response).toMatchObject({ merchantName: 'Blue Bottle', transaction: { transactionId: 'posted-1' } });
    });
  });

  it('answers 404 when nothing matches', async () => {
    const response = await get();

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, error: 'Not found' });
  });

  it("answers 404 to another user's id", async () => {
    const ownedByUser2 = (row: object) => async ({ where }: { where: { userId?: string } }) =>
      where.userId === undefined || where.userId === 'user-2' ? row : null;
    details.findFirst.mockImplementation(ownedByUser2(DETAIL));
    synced.findFirst.mockImplementation(ownedByUser2(LIVE_ROW));

    expect((await get()).status).toBe(404);
  });

  it('returns the details with a null transaction when the live row is gone', async () => {
    details.findFirst.mockResolvedValue(DETAIL);

    const response = await get();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.response).toMatchObject({ merchantName: 'Blue Bottle', transaction: null });
  });

  it('answers 500 when a query fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    details.findFirst.mockRejectedValue(new Error('down'));

    const response = await get();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: 'Internal server error' });
    logged.mockRestore();
  });
});

describe('merchant summary of the mobile transaction details', () => {
  const summary = async () => (await (await get()).json()).response.merchantSummary;

  beforeEach(() => {
    details.findFirst.mockResolvedValue(DETAIL);
    synced.findFirst.mockResolvedValue(LIVE_ROW);
    synced.findMany.mockResolvedValue([LIVE_ROW]);
  });

  it("matches the user's visible rows by merchant entity or by name", async () => {
    details.findMany.mockResolvedValue([{ transaction_id: 'tx-1' }, { transaction_id: 'tx-2' }]);

    expect(await summary()).toEqual({ count: 1, average: 12, monthTotal: 12, monthKey: '2026-12' });
    expect(details.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', merchant_entity_id: 'entity-1' },
      select: { transaction_id: true },
    });
    expect(synced.findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        userId: 'user-1',
        userSoftDeleted: false,
        OR: [
          { transaction_id: { in: ['tx-1', 'tx-2'] } },
          { merchant_name: { equals: 'Blue Bottle', mode: 'insensitive' } },
        ],
      },
    });
  });

  it('matches by name alone when there is no entity id', async () => {
    details.findFirst.mockResolvedValue({ ...DETAIL, merchant_entity_id: null });

    expect(await summary()).toMatchObject({ count: 1 });
    expect(details.findMany).not.toHaveBeenCalled();
    expect(synced.findMany.mock.calls[0][0].where).toEqual({
      userId: 'user-1',
      userSoftDeleted: false,
      OR: [{ merchant_name: { equals: 'Blue Bottle', mode: 'insensitive' } }],
    });
  });

  it('matches by entity alone when there is no name', async () => {
    details.findFirst.mockResolvedValue({ ...DETAIL, merchant_name: null });
    details.findMany.mockResolvedValue([{ transaction_id: 'tx-1' }]);

    expect(await summary()).toMatchObject({ count: 1 });
    expect(synced.findMany.mock.calls[0][0].where.OR).toEqual([{ transaction_id: { in: ['tx-1'] } }]);
  });

  it('takes pattern characters in a merchant name literally', async () => {
    details.findFirst.mockResolvedValue({ ...DETAIL, merchant_entity_id: null, merchant_name: '100%_A\\B' });

    await summary();

    expect(synced.findMany.mock.calls[0][0].where.OR).toEqual([
      { merchant_name: { equals: '100\\%\\_A\\\\B', mode: 'insensitive' } },
    ]);
  });

  it.each([
    ['the report row, not the authorized date', { date: '2026-12-01' }, '2026-11-30', '2026-12'],
    ['the report row when there is no authorized date', { date: '2026-12-01' }, null, '2026-12'],
    ['the authorized date when the report row holds other text', { date: '12/01/2026' }, '2026-11-30', '2026-11'],
    ['the authorized date when there is no report row', null, '2026-11-30', '2026-11'],
  ])('without a live row, takes the month from %s', async (_name, reportRow, authorized_date, monthKey) => {
    details.findFirst.mockResolvedValue({ ...DETAIL, authorized_date });
    synced.findFirst.mockResolvedValue(null);
    reportRows.findFirst.mockResolvedValue(reportRow);

    expect(await summary()).toMatchObject({ count: 1, average: 12, monthKey });
    expect(reportRows.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', transaction_id: 'tx-1' },
      select: { date: true },
    });
  });

  it.each([
    ['the merchant is unknown', { merchant_entity_id: null, merchant_name: null }, LIVE_ROW],
    ['the transaction is a transfer', {}, { ...LIVE_ROW, category: ['Payment', 'Credit Card'] }],
    ['no date is known', { authorized_date: null }, null],
  ])('is null, without reading the merchant rows, when %s', async (_name, detailOverrides, liveRow) => {
    details.findFirst.mockResolvedValue({ ...DETAIL, ...detailOverrides });
    synced.findFirst.mockResolvedValue(liveRow);

    expect(await summary()).toBeNull();
    expect(details.findMany).not.toHaveBeenCalled();
    expect(synced.findMany).not.toHaveBeenCalled();
  });
});
