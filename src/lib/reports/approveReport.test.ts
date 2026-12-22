import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('./testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: fake.client, fake };
});

import * as prismaModule from '@lib/prisma/prismaClient';
import { approveReport } from './approveReport';
import type { createFakePrisma } from './testing/fakePrisma';
import { REPORT_ID, reportRow, syncedRow, USER_ID } from './testing/fixtures';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };

const report = () => fake.rows('report')[0];
const approve = (displayedTotals?: Parameters<typeof approveReport>[0]['displayedTotals']) =>
  approveReport({ userId: USER_ID, reportId: REPORT_ID, displayedTotals });
const RIGHT_TOTALS = { shopping: 20, expenses: -20, total: -20 };

beforeEach(() => {
  fake.reset({
    report: [reportRow(RIGHT_TOTALS)],
    syncedTransaction: [syncedRow(1), syncedRow(2), syncedRow(3, { userSoftDeleted: true })],
  });
});

const expectNotLocked = () => {
  expect(report()).toMatchObject({ status: 'PENDING_APPROVAL', approvedAt: null });
  expect(fake.rows('transaction')).toEqual([]);
};

describe('approveReport', () => {
  it('locks matching totals and freezes only the rows that count', async () => {
    expect(await approve()).toMatchObject({ ok: true, transactionsAdded: 2 });
    expect(report()).toMatchObject({ status: 'APPROVED', ...RIGHT_TOTALS });
    expect(fake.rows('transaction').map((t) => t.transaction_id)).toEqual(['tx-1', 'tx-2']);
  });

  it('takes the report lock before it reads the rows', async () => {
    await approve();
    const calls = fake.calls();
    expect(calls.slice(calls.indexOf('BEGIN') + 1)).toEqual([
      'report.updateMany',
      'report.findUniqueOrThrow',
      'syncedTransaction.findMany',
      'report.updateMany',
      'transaction.createMany',
    ]);
  });

  it('stores fresh totals but locks nothing when they changed, then accepts a second approval', async () => {
    fake.rows('syncedTransaction').push(syncedRow(4, { amount: 5 }));

    expect(await approve()).toMatchObject({ ok: false, httpStatus: 409, code: 'TOTALS_CHANGED' });
    expectNotLocked();
    expect(report()).toMatchObject({ shopping: 25, expenses: -25, total: -25 });

    expect(await approve()).toMatchObject({ ok: true, transactionsAdded: 3 });
  });

  it('refuses when only the split between categories changed', async () => {
    Object.assign(fake.rows('syncedTransaction')[0], { userCategoryOverride: 'Groceries' });

    expect(await approve()).toMatchObject({ ok: false, code: 'TOTALS_CHANGED' });
    expectNotLocked();
    expect(report()).toMatchObject({ shopping: 10, groceries: 10, total: -20 });
  });

  it.each([{ total: -19.99 }, { shopping: 10 }])(
    'refuses when the client displayed other totals than the stored ones (%j)',
    async (displayed) => {
      expect(await approve(displayed)).toMatchObject({ ok: false, code: 'TOTALS_CHANGED' });
      expectNotLocked();
      expect(report()).toMatchObject(RIGHT_TOTALS);
    }
  );

  it('ignores float noise below a cent', async () => {
    expect(await approve({ shopping: 20.000000000000004, total: -20 })).toMatchObject({ ok: true });
  });

  it('refuses a report whose rows are all gone and keeps its totals', async () => {
    fake.reset({ report: [reportRow(RIGHT_TOTALS)] });

    const result = await approve();

    expect(result).toMatchObject({ ok: false, httpStatus: 409 });
    expect(result).not.toHaveProperty('code');
    expectNotLocked();
    expect(report()).toMatchObject(RIGHT_TOTALS);
  });

  it('asks again with the smaller totals when only some rows are gone', async () => {
    fake.rows('syncedTransaction').splice(0, 1);

    expect(await approve()).toMatchObject({ ok: false, code: 'TOTALS_CHANGED' });
    expect(report()).toMatchObject({ shopping: 10, total: -10 });
  });

  it.each([
    ['before the check', (approveNow: () => void) => approveNow()],
    ['between check and lock', (approveNow: () => void) => fake.onBeforeTransaction(approveNow)],
  ])('keeps the message mobile relies on when approved elsewhere %s', async (_label, schedule) => {
    schedule(() => Object.assign(report(), { status: 'APPROVED' }));

    expect(await approve()).toEqual({ ok: false, message: 'Report is already APPROVED', httpStatus: 409 });
    expect(fake.rows('transaction')).toEqual([]);
  });

  it("does not approve another user's report", async () => {
    Object.assign(report(), { userId: 'user-2' });
    expect(await approve()).toMatchObject({ ok: false, httpStatus: 403 });
  });
});
