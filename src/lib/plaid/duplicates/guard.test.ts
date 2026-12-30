import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@generated/prisma/client';

type FailingWrite = 'upsert' | 'syncedDelete' | 'detailCreate' | 'detailDelete';
type Row = Record<string, unknown> & { transaction_id: string; userSoftDeleted: boolean };

const { state, transactionsSync } = vi.hoisted(() => ({
  state: {
    rows: [] as Row[],
    details: [] as Row[],
    reportRows: [] as Row[],
    institutionName: '',
    lastSyncAt: null as Date | null,
    failNext: null as FailingWrite | null,
  },
  transactionsSync: vi.fn(),
}));

vi.mock('../client', () => ({ plaidClient: { transactionsSync } }));
vi.mock('@lib/crypto/decryptSecret', () => ({ decryptSecret: (value: string) => value }));
// A small in-memory SyncedTransaction table, so the real sync code decides what is saved.
vi.mock('@lib/prisma/prismaClient', () => {
  type Where = Record<string, unknown>;
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([key, value]) => {
      const list = (value as { in?: unknown[] } | null)?.in;
      return list ? list.includes(row[key]) : row[key] === value;
    });
  const update = (row: Row, data: object) => Object.assign(row, data);
  // Lazy, like Prisma: nothing is written until the operation is awaited or $transaction runs it.
  const lazy = (run: () => unknown) => ({
    then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
      Promise.resolve().then(run).then(resolve, reject),
  });
  const failIfAsked = (write: FailingWrite) => {
    if (state.failNext !== write) return;
    state.failNext = null;
    throw new Error('database down');
  };
  return {
    default: {
      plaidAccount: {
        findUnique: async () => ({
          id: 'item',
          userId: 'user-1',
          accessToken: 'token',
          institutionName: state.institutionName,
          cursor: state.lastSyncAt && { cursor: 'c', lastSyncAt: state.lastSyncAt },
        }),
      },
      plaidSyncLock: { create: async () => ({ acquiredAt: new Date() }), deleteMany: async () => ({ count: 1 }) },
      plaidCursor: { upsert: async () => ({}) },
      syncedTransaction: {
        findMany: async ({ where }: { where: Where }) =>
          state.rows.filter((row) => matches(row, where)).map((row) => ({ ...row })),
        updateMany: ({ where, data }: { where: Where; data: object }) =>
          lazy(() => state.rows.filter((row) => matches(row, where)).forEach((row) => update(row, data))),
        deleteMany: ({ where }: { where: Where }) =>
          lazy(() => {
            failIfAsked('syncedDelete');
            state.rows = state.rows.filter((row) => !matches(row, where));
          }),
        upsert: (args: { where: Record<string, Where>; create: Row; update: object }) => lazy(() => {
          failIfAsked('upsert');
          const existing = state.rows.find((row) => matches(row, args.where.transaction_id_plaidAccountId));
          if (existing) return update(existing, args.update);
          const defaults = {
            userSoftDeleted: false,
            notes: null,
            userCategoryOverride: null,
            categorySource: null,
            userAmountOverride: null,
            createdAt: new Date(),
          };
          const id = `row-${args.create.transaction_id}`;
          return state.rows.push(Object.assign(defaults, args.create, { id }));
        }),
      },
      plaidTransactionDetail: {
        deleteMany: ({ where }: { where: Where }) =>
          lazy(() => {
            state.details = state.details.filter((row) => !matches(row, where));
          }),
        createMany: ({ data }: { data: Row[] }) =>
          lazy(() => {
            failIfAsked('detailCreate');
            state.details.push(...data);
          }),
      },
      // Stands in for the one raw statement of the sync, removeDetailsOp. Its SQL text is checked
      // in ../details/syncWrites.test.ts; here only its parameters are read: the user, then the ids.
      $executeRaw: (strings: TemplateStringsArray, ...parameters: unknown[]) =>
        lazy(() => {
          failIfAsked('detailDelete');
          const [userId, ...ids] = Prisma.sql(strings, ...parameters).values;
          const isUsed = ({ transaction_id }: Row) =>
            [...state.rows, ...state.reportRows].some((row) => matches(row, { userId, transaction_id }));
          state.details = state.details.filter(
            (row) => !matches(row, { userId, transaction_id: { in: ids } }) || isUsed(row)
          );
        }),
      // All or nothing.
      $transaction: async (operations: PromiseLike<unknown>[]) => {
        const before = state.rows.map((row) => ({ ...row }));
        const detailsBefore = state.details.map((row) => ({ ...row }));
        try {
          for (const operation of operations) await operation;
        } catch (error) {
          state.rows = before;
          state.details = detailsBefore;
          throw error;
        }
      },
    },
  };
});

import prisma from '@lib/prisma/prismaClient';
import { syncTransactionsForAccount } from '../syncTransactions';

const HOUR_MS = 60 * 60 * 1000;
const purchase = (transaction_id: string, date: string, extra: object = {}) => ({
  transaction_id,
  account_id: 'card',
  name: 'Publix',
  amount: 75.47,
  date,
  pending: false,
  pending_transaction_id: null,
  ...extra,
});
const linked = { pending_transaction_id: 'pending' };

type Update = { added?: object[]; modified?: object[]; removed?: string[]; lastSyncAt?: Date | null };

// Each update is one page of the same sync. 'mutation' is Plaid asking to start over.
const syncOn = async (day: string, ...pages: (Update | 'mutation')[]) => {
  vi.setSystemTime(new Date(`${day}T12:00:00Z`));
  const [{ lastSyncAt }] = pages as Update[];
  state.lastSyncAt = lastSyncAt === undefined ? new Date(Date.now() - 6 * HOUR_MS) : lastSyncAt;
  pages.forEach((page, index) => {
    if (page === 'mutation') {
      const data = { error_code: 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' };
      transactionsSync.mockRejectedValueOnce({ response: { data } });
      return;
    }
    const removed = (page.removed ?? []).map((transaction_id) => ({ transaction_id }));
    const has_more = index < pages.length - 1;
    transactionsSync.mockResolvedValueOnce({
      data: { added: page.added ?? [], modified: page.modified ?? [], removed, has_more, next_cursor: 'c' },
    });
  });
  await syncTransactionsForAccount('item', { skipDraftRecompute: true });
};
const visible = () => state.rows.filter((row) => !row.userSoftDeleted).map((row) => row.transaction_id);
const find = (id: string) => state.rows.find((row) => row.transaction_id === id);

beforeEach(() => {
  vi.useFakeTimers();
  transactionsSync.mockReset();
  Object.assign(state, {
    rows: [],
    details: [],
    reportRows: [],
    institutionName: 'Coinbase One Card',
    lastSyncAt: null,
    failNext: null,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const first = purchase('first', '2026-12-13', linked);
const late = purchase('late', '2026-12-14');

describe('late copy guard', () => {
  it('saves a late copy hidden, also when Plaid sends it again', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late] });
    await syncOn('2026-12-28', { added: [late] });
    expect(state.rows).toHaveLength(2);
    expect(visible()).toEqual(['first']);
  });

  it('does not hide again a copy the user brought back', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late] });
    find('late')!.userSoftDeleted = false;
    await syncOn('2026-12-28', { added: [late] });
    expect(visible()).toEqual(['first', 'late']);
  });

  it('hides one copy per purchase', async () => {
    await syncOn('2026-12-14', { added: [first, purchase('first-2', '2026-12-13', linked)] });
    await syncOn('2026-12-28', { added: [late] });
    await syncOn('2026-12-28', { added: [purchase('late-2', '2026-12-14'), purchase('real', '2026-12-14')] });
    expect(state.rows.filter((row) => row.userSoftDeleted)).toHaveLength(2);
    expect(visible()).toHaveLength(3);
  });

  it.each([
    ['another bank', { institutionName: 'Chase' }, late, {}],
    ['a long pause in syncing', {}, late, { lastSyncAt: new Date('2026-12-24T12:00:00Z') }],
    ['no earlier sync', {}, late, { lastSyncAt: null }],
    ['its own pending transaction', {}, { ...late, ...linked }, {}],
    ['a different amount', {}, { ...late, amount: 75.48 }, {}],
    ['another account', {}, { ...late, account_id: 'other' }, {}],
    ['a much later date', {}, { ...late, date: '2026-12-19' }, {}],
    ['an earlier date', {}, { ...late, date: '2026-12-12' }, {}],
  ])('keeps a purchase visible with %s', async (_name, connection, added, options) => {
    await syncOn('2026-12-14', { added: [first] });
    Object.assign(state, connection);
    await syncOn('2026-12-28', { added: [added], ...options });
    expect(visible()).toEqual(['first', 'late']);
  });

  it('keeps a purchase visible when the first one has no pending link', async () => {
    await syncOn('2026-12-14', { added: [purchase('first', '2026-12-13')] });
    await syncOn('2026-12-28', { added: [late] });
    expect(visible()).toEqual(['first', 'late']);
  });

  it.each([
    [10, false],
    [11, true],
    [16, true],
    [17, false],
  ])('%i days after the first copy: hidden is %s', async (days, hidden) => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn(new Date(Date.UTC(2026, 11, 14 + days)).toISOString().slice(0, 10), { added: [late] });
    expect(find('late')!.userSoftDeleted).toBe(hidden);
  });

  it('shows the late copy, with the edits, once Plaid removes the first', async () => {
    await syncOn('2026-12-14', { added: [first] });
    Object.assign(find('first')!, { notes: 'party', userCategoryOverride: 'Groceries', categorySource: 'user' });
    await syncOn('2026-12-28', { added: [late] });
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(visible()).toEqual(['late']);
    expect(find('late')).toMatchObject({ notes: 'party', userCategoryOverride: 'Groceries', categorySource: 'user' });
  });

  it('keeps the late copy visible when Plaid replaces the first in one update', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late], removed: ['first'] });
    expect(visible()).toEqual(['late']);
  });

  it('keeps a purchase removed when the user had removed it', async () => {
    await syncOn('2026-12-14', { added: [first] });
    find('first')!.userSoftDeleted = true;
    await syncOn('2026-12-28', { added: [late] });
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(visible()).toEqual([]);
  });

  describe('two identical purchases', () => {
    const first2 = purchase('first-2', '2026-12-13', linked);
    const late2 = purchase('late-2', '2026-12-14');
    beforeEach(async () => {
      await syncOn('2026-12-14', { added: [first, first2] });
    });

    it.each([
      [['first'], ['first-2']],
      [['first-2'], ['first']],
      [['first', 'first-2'], []],
      [['late'], ['first-2']],
      [['late-2'], ['first']],
    ])('still counts every purchase after Plaid removes %j, then %j', async (one, two) => {
      await syncOn('2026-12-28', { added: [late, late2] });
      await syncOn('2027-01-10', { removed: one });
      expect(visible()).toHaveLength(2);
      await syncOn('2027-01-11', { removed: two });
      expect(visible()).toHaveLength(2);
    });

    it('still counts both when Plaid replaces one in the same update', async () => {
      await syncOn('2026-12-28', { added: [late], removed: ['first'] });
      expect(visible().sort()).toEqual(['first-2', 'late']);
    });
  });

  it('keeps the edits when Plaid replaces the first copy in one update', async () => {
    await syncOn('2026-12-14', { added: [first] });
    Object.assign(find('first')!, { notes: 'party', userAmountOverride: 40 });
    await syncOn('2026-12-28', { added: [late], removed: ['first'] });
    expect(find('late')).toMatchObject({ userSoftDeleted: false, notes: 'party', userAmountOverride: 40 });
  });

  it('keeps a removed purchase removed when Plaid replaces it in one update', async () => {
    await syncOn('2026-12-14', { added: [first] });
    find('first')!.userSoftDeleted = true;
    await syncOn('2026-12-28', { added: [late], removed: ['first'] });
    expect(visible()).toEqual([]);
  });

  it('marks a hidden copy with a note, and keeps edits made on it when it comes back', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late] });
    expect(find('late')!.notes).toBe('Deleted because its duplicated');
    Object.assign(find('late')!, {
      notes: 'mine | Deleted because its duplicated',
      userCategoryOverride: 'Groceries',
      categorySource: 'user',
    });
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(find('late')).toMatchObject({
      userSoftDeleted: false,
      notes: 'mine',
      userCategoryOverride: 'Groceries',
      categorySource: 'user',
    });
  });

  // The user removed the extra copy by hand. When the first one goes too, the purchase
  // must not disappear, so the copy needs no note from the guard to come back.
  it('brings back a copy the user removed as a duplicate', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late], lastSyncAt: null });
    find('late')!.userSoftDeleted = true;
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(visible()).toEqual(['late']);
  });

  it('prefers a category the user chose over an automatic one', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late] });
    Object.assign(find('first')!, { userCategoryOverride: 'Shopping', categorySource: 'ai' });
    Object.assign(find('late')!, { userCategoryOverride: 'Groceries', categorySource: 'user' });
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(find('late')).toMatchObject({ userCategoryOverride: 'Groceries', categorySource: 'user' });
  });

  it('keeps the edits on the first copy when both have some, as only that one was visible', async () => {
    await syncOn('2026-12-14', { added: [first] });
    await syncOn('2026-12-28', { added: [late] });
    Object.assign(find('first')!, { notes: 'new', userCategoryOverride: 'Shopping', categorySource: 'user' });
    Object.assign(find('late')!, { notes: 'old', userCategoryOverride: 'Groceries', categorySource: 'user' });
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(find('late')).toMatchObject({ notes: 'new', userCategoryOverride: 'Shopping' });
  });

  it('shows one copy, not two, when the delete fails and the sync runs again', async () => {
    const [first2, late2] = [purchase('first-2', '2026-12-13', linked), purchase('late-2', '2026-12-14')];
    await syncOn('2026-12-14', { added: [first, first2] });
    await syncOn('2026-12-28', { added: [late, late2] });
    state.failNext = 'syncedDelete';
    await expect(syncOn('2027-01-10', { removed: ['first'] })).rejects.toThrow('database down');
    expect(visible()).toHaveLength(2);
    await syncOn('2027-01-10', { removed: ['first'] });
    expect(visible()).toHaveLength(2);
  });

  describe('when Plaid removes the first copy on one page and adds the late one on the next', () => {
    const pages = [{ removed: ['first'] }, { added: [late] }];

    it.each([
      ['in one go', pages],
      ['after starting over', [pages[0], 'mutation' as const, ...pages]],
      ['after starting over at the end', [...pages, 'mutation' as const, ...pages]],
    ])('keeps the edits, %s', async (_name, sent) => {
      await syncOn('2026-12-14', { added: [first] });
      Object.assign(find('first')!, { notes: 'party', userCategoryOverride: 'Groceries', categorySource: 'user' });
      await syncOn('2026-12-28', ...sent);
      expect(state.rows).toHaveLength(1);
      expect(find('late')).toMatchObject({
        userSoftDeleted: false,
        notes: 'party',
        userCategoryOverride: 'Groceries',
        categorySource: 'user',
      });
    });

    it('keeps a purchase the user removed removed', async () => {
      await syncOn('2026-12-14', { added: [first] });
      find('first')!.userSoftDeleted = true;
      await syncOn('2026-12-28', ...pages);
      expect(visible()).toEqual([]);
    });

    it('does not hide it as a copy of another identical purchase', async () => {
      await syncOn('2026-12-14', { added: [purchase('first-2', '2026-12-13', linked), first] });
      await syncOn('2026-12-28', ...pages);
      expect(visible()).toEqual(['first-2', 'late']);
    });

    it('uses a removed first copy only once', async () => {
      await syncOn('2026-12-14', { added: [first] });
      find('first')!.userSoftDeleted = true;
      await syncOn('2026-12-28', ...pages, { added: [purchase('real', '2026-12-14')] });
      expect(visible()).toEqual(['real']);
    });
  });

  describe('two identical purchases, both replaced in one sync', () => {
    const first2 = purchase('first-2', '2026-12-13', linked);
    const late2 = purchase('late-2', '2026-12-14');
    const [one, two] = [{ added: [late], removed: ['first'] }, { added: [late2], removed: ['first-2'] }];

    it.each([
      ['the second copy arrives alone', [one, { added: [late2] }], ['first-2', 'late']],
      ['Plaid asks to start over', [one, 'mutation' as const, one, { added: [late2] }], ['first-2', 'late']],
      ['the first copy left a page earlier', [{ removed: ['first'] }, { added: [late] }, { added: [late2] }], ['first-2', 'late']],
      ['both are replaced', [one, two], ['late', 'late-2']],
      ['the second first copy leaves before its copy arrives', [one, { removed: ['first-2'] }, { added: [late2] }], ['late', 'late-2']],
    ])('counts two when %s', async (_name, sent, expected) => {
      await syncOn('2026-12-14', { added: [first, first2] });
      await syncOn('2026-12-28', ...sent);
      expect(visible()).toEqual(expected);
    });

    it('counts one when the user had removed the first of them', async () => {
      await syncOn('2026-12-14', { added: [first, first2] });
      find('first')!.userSoftDeleted = true;
      await syncOn('2026-12-28', one, { removed: ['first-2'] }, { added: [late2] });
      expect(visible()).toEqual(['late-2']);
    });
  });
});

// Here because this file already runs the real sync on an in-memory table.
describe('transaction details in the sync', () => {
  const details = () => state.details.map((row) => [row.transaction_id, row.website]);

  it('saves details for added and modified transactions', async () => {
    await syncOn('2026-12-14', { added: [{ ...first, website: 'old.test' }] });
    await syncOn('2026-12-15', { added: [late], modified: [{ ...first, website: 'new.test' }] });
    expect(details()).toEqual([
      ['late', null],
      ['first', 'new.test'],
    ]);
  });

  it('removes the details of a removed transaction unless a report still holds it', async () => {
    await syncOn('2026-12-14', { added: [first, late] });
    state.reportRows = [
      { userId: 'user-1', transaction_id: 'first', userSoftDeleted: false },
      // Another user's report must not keep it.
      { userId: 'user-2', transaction_id: 'late', userSoftDeleted: false },
    ];
    await syncOn('2026-12-15', { removed: ['first', 'late'] });
    expect(state.rows).toEqual([]);
    expect(details()).toEqual([['first', null]]);
  });

  it('keeps the details when a report is approved right before the removal', async () => {
    await syncOn('2026-12-14', { added: [first] });
    const { $transaction } = prisma;
    vi.spyOn(prisma, '$transaction').mockImplementationOnce((operations) => {
      state.reportRows = [{ userId: 'user-1', transaction_id: 'first', userSoftDeleted: false }];
      return $transaction(operations);
    });
    await syncOn('2026-12-15', { removed: ['first'] });
    expect(state.rows).toEqual([]);
    expect(details()).toEqual([['first', null]]);
  });

  // The rows and their details are saved in one transaction, whichever write fails.
  it.each(['upsert', 'detailCreate'] as const)('saves neither rows nor details when the %s fails', async (write) => {
    state.failNext = write;
    await expect(syncOn('2026-12-14', { added: [first, late] })).rejects.toThrow('database down');
    expect(state.rows).toEqual([]);
    expect(details()).toEqual([]);
  });

  it.each(['syncedDelete', 'detailDelete'] as const)(
    'removes neither rows nor details when the %s fails',
    async (write) => {
      await syncOn('2026-12-14', { added: [first] });
      state.failNext = write;
      await expect(syncOn('2026-12-15', { removed: ['first'] })).rejects.toThrow('database down');
      expect(visible()).toHaveLength(1);
      expect(details()).toEqual([['first', null]]);
    }
  );
});
