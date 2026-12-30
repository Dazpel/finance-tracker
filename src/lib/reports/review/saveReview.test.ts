import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('../testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: fake.client, fake };
});

import * as prismaModule from '@lib/prisma/prismaClient';
import type { createFakePrisma } from '../testing/fakePrisma';
import { REPORT_ID, reportRow, syncedRow, USER_ID } from '../testing/fixtures';
import { saveReview } from './saveReview';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };

const amazon = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { merchant_name: 'Amazon', ...overrides });
const save = (overrides: Partial<Parameters<typeof saveReview>[0]> = {}) =>
  saveReview({
    userId: USER_ID,
    reportId: REPORT_ID,
    ids: ['row-1'],
    shownCategory: 'Shopping',
    category: 'Shopping',
    ...overrides,
  });
const synced = (n: number) => fake.rows('syncedTransaction').find((row) => row.id === `row-${n}`);

beforeEach(() => {
  fake.reset({ report: [reportRow()], syncedTransaction: [amazon(1), amazon(2)] });
});

describe('saveReview', () => {
  it('confirms the shown category', async () => {
    expect(await save()).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(synced(1)).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'user' });
  });

  it("changes the category and leaves the merchant's other rows alone", async () => {
    expect(await save({ category: 'Groceries' })).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(synced(1)).toMatchObject({ userCategoryOverride: 'Groceries', categorySource: 'user' });
    expect(synced(2)).toEqual(amazon(2));
  });

  it('saves a row that only had a default category', async () => {
    Object.assign(synced(1)!, { userCategoryOverride: null, categorySource: null });

    expect(await save()).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(synced(1)).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'user' });
  });

  it('skips a row that no longer has the shown category', async () => {
    expect(await save({ shownCategory: 'Car', category: 'Car' })).toEqual({ ok: true, updated: 0, skipped: 1 });
    expect(synced(1)).toMatchObject(amazon(1));
  });

  it('saves the valid ids and skips the ones that are not in the queue', async () => {
    const others = [
      amazon(3, { userId: 'user-2' }),
      amazon(4, { date: '2025-12-01' }),
      amazon(5, { userSoftDeleted: true }),
      amazon(6, { categorySource: 'lookup' }),
      // Replaced by row 8, which is not in the request.
      amazon(7, { pending: true }),
    ];
    fake.rows('syncedTransaction').push(
      ...others,
      amazon(8, { pending: false, pending_transaction_id: 'tx-7', categorySource: 'user' })
    );
    const ids = ['row-1', 'row-3', 'row-4', 'row-5', 'row-6', 'row-7', 'unknown'];

    expect(await save({ ids, category: 'Groceries' })).toEqual({ ok: true, updated: 1, skipped: 6 });
    expect([3, 4, 5, 6, 7].map(synced)).toMatchObject(others);
    // Not even locked: that would have set updatedAt.
    expect(synced(3)).toEqual(others[0]);
  });

  // Its bank category can still change to a card payment, which a saved answer would override.
  it('skips a row that has not posted yet', async () => {
    Object.assign(synced(1)!, { pending: true });

    expect(await save()).toEqual({ ok: true, updated: 0, skipped: 1 });
    expect(synced(1)).toMatchObject(amazon(1, { pending: true }));
  });

  // Other writers do not take the report lock. The fake does not model row locks, so this
  // lets the other change commit while the first write to the rows waits for it.
  it.each([
    ['the AI gave another category', { userCategoryOverride: 'Groceries', categorySource: 'ai' }],
    ['a spread correction changed', { userCategoryOverride: 'Groceries', categorySource: 'lookup' }],
    ['the bank now calls a card payment', { category: ['Payment', 'Credit Card'] }],
    ['the bank moved to another month', { date: '2025-12-01' }],
  ])('skips a row that %s while the save waited for it', async (_label, change) => {
    Object.assign(synced(1)!, { userCategoryOverride: null, categorySource: null });
    const { syncedTransaction } = prismaModule.default;
    const updateMany = syncedTransaction.updateMany;
    vi.spyOn(syncedTransaction, 'updateMany').mockImplementationOnce(((args: Parameters<typeof updateMany>[0]) => {
      Object.assign(synced(1)!, change);
      return updateMany(args);
    }) as unknown as typeof updateMany);

    expect(await save({ ids: ['row-1', 'row-2'] })).toEqual({ ok: true, updated: 1, skipped: 1 });
    expect(synced(1)).toMatchObject({ userCategoryOverride: null, categorySource: null, ...change });
    expect(synced(2)).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'user' });
  });

  it('counts duplicate ids once', async () => {
    expect(await save({ ids: ['row-1', 'row-1', 'nope', 'nope'] })).toEqual({ ok: true, updated: 1, skipped: 1 });
  });

  it('locks the report, then the rows, before it reads and writes them', async () => {
    await save();
    const calls = fake.calls();

    expect(calls.slice(calls.indexOf('BEGIN') + 1)).toEqual([
      'report.updateMany',
      'syncedTransaction.updateMany',
      'syncedTransaction.findMany',
      'syncedTransaction.updateMany',
    ]);
  });

  it.each([
    ['before the check', (approveNow: () => void) => approveNow()],
    ['between check and lock', (approveNow: () => void) => fake.onBeforeTransaction(approveNow)],
  ])('changes nothing when the month was approved %s', async (_label, schedule) => {
    schedule(() => Object.assign(fake.rows('report')[0], { status: 'APPROVED' }));

    expect(await save({ category: 'Groceries' })).toEqual({ ok: false, reason: 'APPROVED' });
    expect(fake.rows('syncedTransaction')).toEqual([amazon(1), amazon(2)]);
  });

  it("does not find another user's report", async () => {
    Object.assign(fake.rows('report')[0], { userId: 'user-2' });

    expect(await save()).toEqual({ ok: false, reason: 'NOT_FOUND' });
    expect(fake.calls()).not.toContain('BEGIN');
  });
});
