import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findAccounts } = vi.hoisted(() => ({ findAccounts: vi.fn() }));

vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('@lib/reports/testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: { ...fake.client, plaidAccount: { findMany: findAccounts } }, fake };
});

import * as prismaModule from '@lib/prisma/prismaClient';
import type { createFakePrisma } from '@lib/reports/testing/fakePrisma';
import { reportRow, syncedRow, USER_ID } from '@lib/reports/testing/fixtures';
import { getEffectiveSpending } from './getEffectiveSpending';

const { fake, default: prisma } = prismaModule as unknown as {
  fake: ReturnType<typeof createFakePrisma>;
  default: Record<string, { findMany: (args: { where: Record<string, unknown> }) => unknown }>;
};

const NOVEMBER = { startDate: '2025-11-01', endDate: '2025-11-30' };

const live = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { plaidAccountId: 'bank-1', pending: false, pending_transaction_id: null, ...overrides });

const frozen = (n: number, reportId: string, overrides: Record<string, unknown> = {}) => ({
  id: `frozen-${n}`,
  userId: USER_ID,
  reportId,
  transaction_id: `ftx-${n}`,
  account_id: 'acc-1',
  name: `Frozen ${n}`,
  amount: 20,
  date: '2025-11-10',
  category: ['groceries'],
  notes: null,
  ...overrides,
});

const approved = (id: string, month: number, overrides: Record<string, unknown> = {}) =>
  reportRow({ id, month, status: 'APPROVED', ...overrides });

const handMade = (id: string, createdAt: string, overrides: Record<string, unknown> = {}) =>
  reportRow({
    id,
    status: 'APPROVED',
    autoMaintainedAt: null,
    month: null,
    year: null,
    createdAt: new Date(createdAt),
    ...overrides,
  });

const idsFor = async (range = NOVEMBER, userId = USER_ID) =>
  (await getEffectiveSpending(userId, range)).transactions.map((row) => row.id);

const transactionsFor = async (range = NOVEMBER) => (await getEffectiveSpending(USER_ID, range)).transactions;

beforeEach(() => {
  vi.restoreAllMocks();
  fake.reset();
  findAccounts.mockReset();
  findAccounts.mockResolvedValue([{ id: 'bank-1', institutionName: 'Test Bank' }]);
});

describe('getEffectiveSpending', () => {
  it('uses the frozen rows of an approved auto-maintained report, not the live ones', async () => {
    fake.reset({
      report: [approved('auto', 11)],
      transaction: [frozen(1, 'auto')],
      syncedTransaction: [live(1)],
    });

    expect(await transactionsFor()).toEqual([
      {
        id: 'frozen-1',
        transactionId: 'ftx-1',
        date: '2025-11-10',
        name: 'Frozen 1',
        merchant: null,
        institution: null,
        pending: false,
        category: 'Groceries',
        amount: 20,
        source: 'frozen',
      },
    ]);
  });

  it.each([
    ['no report', []],
    ['a pending report', [reportRow()]],
    ['a draft report', [reportRow({ status: 'DRAFT' })]],
  ])('uses live rows for a month with %s', async (_label, report) => {
    fake.reset({ report, syncedTransaction: [live(1, { merchant_name: 'Shop Inc', pending: true })] });

    expect(await transactionsFor()).toEqual([
      {
        id: 'row-1',
        transactionId: 'tx-1',
        date: '2025-11-05',
        name: 'Store 1',
        merchant: 'Shop Inc',
        institution: 'Test Bank',
        pending: true,
        category: 'Shopping',
        amount: 10,
        source: 'live',
      },
    ]);
  });

  it('applies category and amount overrides to live rows and keeps the stored sign', async () => {
    fake.reset({
      syncedTransaction: [
        live(1, { userCategoryOverride: 'car', userAmountOverride: 0 }),
        live(2, { userCategoryOverride: 'Revenue', amount: -500 }),
      ],
    });

    expect(await transactionsFor()).toMatchObject([
      { id: 'row-2', category: 'Revenue', amount: -500 },
      { id: 'row-1', category: 'Car', amount: 0 },
    ]);
  });

  it('uses hand-made reports for a month with no synced rows', async () => {
    fake.reset({
      report: [
        handMade('manual', '2025-12-01'),
        handMade('manual-annual', '2025-12-02', { reportType: 'ANNUAL' }),
      ],
      transaction: [
        frozen(1, 'manual', { category: ['Food and Drink'] }),
        frozen(2, 'manual', { date: '2025-10-31' }),
        frozen(3, 'manual-annual'),
      ],
      syncedTransaction: [live(1, { date: '2025-10-05' })],
    });

    expect(await transactionsFor()).toMatchObject([
      { id: 'frozen-1', category: 'Food & Drink', merchant: null, institution: null, source: 'frozen' },
    ]);
  });

  it('ignores hand-made reports when the month has synced rows', async () => {
    fake.reset({
      report: [handMade('manual', '2025-12-01')],
      transaction: [frozen(1, 'manual')],
      syncedTransaction: [live(1)],
    });

    expect(await idsFor()).toEqual(['row-1']);
  });

  it('returns nothing when the only synced rows are excluded, and no hand-made rows either', async () => {
    fake.reset({
      report: [handMade('manual', '2025-12-01')],
      transaction: [frozen(1, 'manual')],
      syncedTransaction: [live(1, { userSoftDeleted: true })],
    });

    expect(await idsFor()).toEqual([]);
  });

  it('counts a month with both a hand-made and an auto-maintained report once', async () => {
    fake.reset({
      report: [handMade('manual', '2025-12-01'), approved('auto', 11)],
      transaction: [frozen(1, 'manual'), frozen(2, 'auto')],
    });

    expect(await idsFor()).toEqual(['frozen-2']);
  });

  it.each([
    ['listed last', ['old', 'new']],
    ['listed first', ['new', 'old']],
  ])('keeps a transaction shared by hand-made reports once, from the newest report %s', async (_label, order) => {
    const reports = { old: handMade('old', '2025-12-01'), new: handMade('new', '2025-12-20') };
    const rows = {
      old: frozen(1, 'old', { transaction_id: 'shared', amount: 1 }),
      new: frozen(2, 'new', { transaction_id: 'shared', amount: 2 }),
    };
    const keys = order as (keyof typeof reports)[];
    fake.reset({ report: keys.map((key) => reports[key]), transaction: keys.map((key) => rows[key]) });

    expect(await transactionsFor()).toMatchObject([{ id: 'frozen-2', amount: 2 }]);
  });

  it('counts a charge once when merging reports left it in an approved report and in the synced rows', async () => {
    // Merging November and December moves December's frozen rows into November's
    // report and deletes December's report, but December's synced rows stay.
    fake.reset({
      report: [approved('auto', 11)],
      transaction: [frozen(1, 'auto'), frozen(2, 'auto', { transaction_id: 'tx-1', date: '2025-12-05' })],
      syncedTransaction: [live(1, { date: '2025-12-05' }), live(2, { date: '2025-12-06' })],
    });

    expect(await idsFor({ startDate: '2025-11-01', endDate: '2025-12-31' })).toEqual(['row-2', 'frozen-2', 'frozen-1']);
    expect(await idsFor({ startDate: '2025-12-01', endDate: '2025-12-31' })).toEqual(['row-2', 'row-1']);
  });

  it('counts a charge once when it sits in an approved report and in a hand-made report', async () => {
    fake.reset({
      report: [approved('auto', 11), handMade('manual', '2025-12-20')],
      transaction: [
        frozen(1, 'auto', { transaction_id: 'shared', date: '2025-12-05' }),
        frozen(2, 'manual', { transaction_id: 'shared', date: '2025-12-05' }),
        frozen(3, 'manual', { date: '2025-12-06' }),
      ],
    });

    expect(await idsFor({ startDate: '2025-11-01', endDate: '2025-12-31' })).toEqual(['frozen-3', 'frozen-1']);
  });

  it('cuts every source to a range that starts and ends mid-month, inclusive', async () => {
    fake.reset({
      report: [approved('auto', 10), handMade('manual', '2026-01-02')],
      transaction: [
        frozen(1, 'auto', { date: '2025-10-14' }),
        frozen(2, 'auto', { date: '2025-10-15' }),
        frozen(3, 'manual', { date: '2025-12-10' }),
        frozen(4, 'manual', { date: '2025-12-11' }),
      ],
      syncedTransaction: [live(1, { date: '2025-11-30' })],
    });

    expect(await idsFor({ startDate: '2025-10-15', endDate: '2025-12-10' })).toEqual([
      'frozen-3',
      'row-1',
      'frozen-2',
    ]);
  });

  it('judges a month by all of its rows, including those outside the range', async () => {
    fake.reset({
      report: [handMade('manual', '2025-12-01')],
      transaction: [frozen(1, 'manual')],
      syncedTransaction: [
        live(1, { date: '2025-11-14', pending: true }),
        live(2, { date: '2025-11-17', pending_transaction_id: 'tx-1' }),
      ],
    });

    expect(await idsFor({ startDate: '2025-11-01', endDate: '2025-11-15' })).toEqual([]);
  });

  it('picks a source per month across a year boundary and sorts by date, then id, descending', async () => {
    fake.reset({
      report: [approved('auto', 11), handMade('manual', '2026-02-01')],
      transaction: [
        frozen(1, 'auto'),
        frozen(2, 'auto'),
        frozen(3, 'manual', { date: '2025-11-20' }),
        frozen(4, 'manual', { date: '2025-12-20' }),
        frozen(5, 'manual', { date: '2026-01-20' }),
      ],
      syncedTransaction: [live(1, { date: '2025-11-25' }), live(2, { date: '2025-12-05' })],
    });

    expect(await idsFor({ startDate: '2025-11-01', endDate: '2026-01-31' })).toEqual([
      'frozen-5',
      'row-2',
      'frozen-2',
      'frozen-1',
    ]);
  });

  describe('rows of an approved report dated outside its month', () => {
    const DECEMBER = { startDate: '2025-12-01', endDate: '2025-12-31' };
    const BOTH = { startDate: '2025-11-01', endDate: '2025-12-31' };
    const strayRows = [
      frozen(1, 'auto'),
      frozen(2, 'auto', { date: '2025-12-15', amount: 50 }),
      frozen(3, 'auto', { date: '' }),
      frozen(4, 'auto', { date: '2025-10-31' }),
      frozen(5, 'auto', { date: '11/05/25' }),
      frozen(6, 'auto', { date: '2025-11-31' }),
    ];
    const liveDecember = { syncedTransaction: [live(1, { date: '2025-12-05' })] };

    it('returns every row for the report month, clamped into it', async () => {
      fake.reset({ report: [approved('auto', 11)], transaction: strayRows });

      const rows = await transactionsFor();

      expect(rows.map(({ id, date }) => [id, date])).toEqual([
        ['frozen-6', '2025-11-30'],
        ['frozen-5', '2025-11-30'],
        ['frozen-3', '2025-11-30'],
        ['frozen-2', '2025-11-30'],
        ['frozen-1', '2025-11-10'],
        ['frozen-4', '2025-11-01'],
      ]);
    });

    it('gives the same rows month by month as for the combined range', async () => {
      fake.reset({ report: [approved('auto', 11)], transaction: strayRows, ...liveDecember });

      const november = await transactionsFor();
      const december = await transactionsFor(DECEMBER);

      expect(december.map((row) => row.id)).toEqual(['row-1']);
      expect(november).toHaveLength(6);
      expect(await transactionsFor(BOTH)).toEqual([...december, ...november]);
    });

    it.each([
      ['an approved report', { report: [approved('december', 12)], transaction: [frozen(9, 'december', { date: '2025-12-09' })] }, ['frozen-9']],
      ['live rows', liveDecember, ['row-1']],
      ['a hand-made report', { report: [handMade('manual', '2026-01-02')], transaction: [frozen(9, 'manual', { date: '2025-12-09' })] }, ['frozen-9']],
      ['no source', {}, []],
    ])('keeps them out of the next month when it uses %s', async (_label, december, expected) => {
      const { report = [], transaction = [], ...rest } = december as Record<string, Record<string, unknown>[]>;
      fake.reset({
        report: [approved('auto', 11), ...report],
        transaction: [...strayRows, ...transaction],
        ...rest,
      });

      expect(await idsFor(DECEMBER)).toEqual(expected);
    });

    it('cuts a mid-month range by the clamped date', async () => {
      fake.reset({ report: [approved('auto', 11)], transaction: strayRows });

      expect(await idsFor({ startDate: '2025-11-01', endDate: '2025-11-15' })).toEqual(['frozen-1', 'frozen-4']);
      expect(await idsFor({ startDate: '2025-11-16', endDate: '2025-11-30' })).toEqual([
        'frozen-6',
        'frozen-5',
        'frozen-3',
        'frozen-2',
      ]);
    });
  });

  it('keeps a hand-made row whose newer copy is dated in a month with synced rows', async () => {
    fake.reset({
      report: [handMade('old', '2025-12-01'), handMade('new', '2025-12-20')],
      transaction: [
        frozen(1, 'old', { transaction_id: 'shared' }),
        frozen(2, 'new', { transaction_id: 'shared', date: '2025-12-02' }),
      ],
      syncedTransaction: [live(1, { date: '2025-12-05' })],
    });

    expect(await idsFor({ startDate: '2025-11-01', endDate: '2025-12-31' })).toEqual(['row-1', 'frozen-1']);
  });

  describe('incomplete months', () => {
    const AUTUMN = { startDate: '2025-10-01', endDate: '2025-12-31' };
    const WITH_TOTALS = { expenses: -3200, total: -3200 };
    const incompleteIn = async (range = AUTUMN, userId = USER_ID) =>
      (await getEffectiveSpending(userId, range)).incompleteMonths;

    it.each([
      ['a draft report with expenses', { status: 'DRAFT', ...WITH_TOTALS }],
      ['a pending report with expenses', WITH_TOTALS],
      ['a pending report with revenue only', { revenue: 500 }],
      ['a pending report whose category totals cancel out', { groceries: 100, shopping: -100 }],
    ])('flags a month without synced rows that has %s', async (_label, report) => {
      fake.reset({ report: [reportRow(report)] });

      expect(await getEffectiveSpending(USER_ID, AUTUMN)).toEqual({ transactions: [], incompleteMonths: ['2025-11'] });
    });

    it('flags such a month also when it falls back to hand-made rows', async () => {
      fake.reset({
        report: [reportRow(WITH_TOTALS), handMade('manual', '2025-12-01')],
        transaction: [frozen(1, 'manual')],
      });

      expect(await getEffectiveSpending(USER_ID, AUTUMN)).toMatchObject({
        transactions: [{ id: 'frozen-1' }],
        incompleteMonths: ['2025-11'],
      });
    });

    it.each([
      ['its stored totals are zero', { report: [reportRow()] }],
      ['the report is approved', { report: [approved('auto', 11, WITH_TOTALS)] }],
      ['it has synced rows', { report: [reportRow(WITH_TOTALS)], syncedTransaction: [live(1)] }],
      [
        'its only synced row was removed by the user',
        { report: [reportRow(WITH_TOTALS)], syncedTransaction: [live(1, { userSoftDeleted: true })] },
      ],
      ['the report is not a monthly one', { report: [reportRow({ ...WITH_TOTALS, reportType: 'ANNUAL' })] }],
      ['the report belongs to another user', { report: [reportRow({ ...WITH_TOTALS, userId: 'user-2' })] }],
    ])('does not flag a month with a report when %s', async (_label, data) => {
      fake.reset(data);

      expect(await incompleteIn()).toEqual([]);
    });

    it('flags a month whose synced rows win over hand-made rows, without changing the rows', async () => {
      fake.reset({
        report: [handMade('manual', '2025-12-01')],
        transaction: [frozen(1, 'manual')],
        syncedTransaction: [live(1, { date: '2025-11-20' })],
      });

      expect(await getEffectiveSpending(USER_ID, AUTUMN)).toMatchObject({
        transactions: [{ id: 'row-1' }],
        incompleteMonths: ['2025-11'],
      });
    });

    it.each([
      ['there are no hand-made rows', [handMade('manual', '2025-12-01')], []],
      ['they are dated in another month', [handMade('manual', '2025-12-01')], [frozen(1, 'manual', { date: '2025-10-31' })]],
      ['their report is annual', [handMade('manual', '2025-12-01', { reportType: 'ANNUAL' })], [frozen(1, 'manual')]],
      ['their report is not approved', [handMade('manual', '2025-12-01', { status: 'DRAFT' })], [frozen(1, 'manual')]],
      ['the month is approved', [handMade('manual', '2025-12-01'), approved('auto', 11)], [frozen(1, 'manual')]],
      ['their report belongs to another user', [handMade('manual', '2025-12-01', { userId: 'user-2' })], [frozen(1, 'manual')]],
      ['the rows belong to another user', [handMade('manual', '2025-12-01')], [frozen(1, 'manual', { userId: 'user-2' })]],
    ])('does not flag a synced month for hand-made rows when %s', async (_label, report, transaction) => {
      fake.reset({ report, transaction, syncedTransaction: [live(1)] });

      expect(await incompleteIn()).toEqual([]);
    });

    it("does not count another user's synced rows as the month's own", async () => {
      fake.reset({ report: [reportRow(WITH_TOTALS)], syncedTransaction: [live(1, { userId: 'user-2' })] });

      expect(await incompleteIn()).toEqual(['2025-11']);
      expect(await incompleteIn(AUTUMN, 'user-2')).toEqual([]);
    });

    it('lists both kinds in ascending order and only months of the range', async () => {
      fake.reset({
        report: [
          reportRow({ id: 'r12', month: 12, ...WITH_TOTALS }),
          reportRow({ id: 'r9', month: 9, ...WITH_TOTALS }),
          reportRow({ id: 'r10', month: 10, ...WITH_TOTALS }),
          handMade('manual', '2025-12-01'),
        ],
        transaction: [frozen(1, 'manual')],
        syncedTransaction: [live(1)],
      });

      expect(await incompleteIn()).toEqual(['2025-10', '2025-11', '2025-12']);
      expect(await incompleteIn(NOVEMBER)).toEqual(['2025-11']);
    });
  });

  it.each([
    ['2025-11-01', 'zzzz', /Invalid date/],
    ['', '2025-11-30', /Invalid date/],
    ['2025-02-30', '2025-11-30', /Invalid date/],
    ['2025-11-1', '2025-11-30', /Invalid date/],
    ['2025-11-30', '2025-11-01', /after/],
    ['1000-01-01', '9999-12-31', /too long/],
  ])('rejects the range "%s" to "%s"', async (startDate, endDate, message) => {
    await expect(transactionsFor({ startDate, endDate })).rejects.toThrow(message);
    expect(fake.calls()).toEqual([]);
  });

  it('never returns rows of another user, even when they point at the user\'s report', async () => {
    const other = { userId: 'user-2' };
    fake.reset({
      report: [approved('auto', 10), handMade('manual', '2026-01-02')],
      transaction: [
        frozen(1, 'auto', { ...other, date: '2025-10-10' }),
        frozen(2, 'manual', { ...other, date: '2025-12-10' }),
      ],
      syncedTransaction: [live(1, other)],
    });

    expect(await idsFor({ startDate: '2025-10-01', endDate: '2025-12-31' })).toEqual([]);
  });

  it('filters every query by user and issues at most five for a 24-month range', async () => {
    fake.reset({
      report: [approved('auto', 11), handMade('manual', '2026-01-02')],
      transaction: [frozen(1, 'auto'), frozen(2, 'manual', { date: '2025-01-10' })],
      syncedTransaction: [live(1, { date: '2025-12-05' })],
    });
    const spies = ['report', 'transaction', 'syncedTransaction'].map((name) => vi.spyOn(prisma[name], 'findMany'));

    const ids = await idsFor({ startDate: '2024-01-01', endDate: '2025-12-31' });

    expect(ids).toEqual(['row-1', 'frozen-1', 'frozen-2']);
    const queries = [...spies.flatMap((spy) => spy.mock.calls), ...findAccounts.mock.calls];
    expect(queries).toHaveLength(5);
    for (const [args] of queries) expect(args.where).toMatchObject({ userId: USER_ID });
    expect(findAccounts.mock.calls[0][0].select).toEqual({ id: true, institutionName: true });
  });
});
