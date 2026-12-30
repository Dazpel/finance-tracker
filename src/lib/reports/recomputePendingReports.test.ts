import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('./testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: fake.client, fake };
});

import * as prismaModule from '@lib/prisma/prismaClient';
import { upsertCurrentMonthDraftReport } from './draftReport';
import type { createFakePrisma } from './testing/fakePrisma';
import { REPORT_ID, reportRow, syncedRow, USER_ID } from './testing/fixtures';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };
const NOW = new Date('2025-12-20T12:00:00.000Z');

const report = (id = REPORT_ID) => fake.rows('report').find((r) => r.id === id)!;
const run = () => upsertCurrentMonthDraftReport(USER_ID, NOW);

describe('pending months follow their live rows', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('picks up a late row, an edited amount and an AI category', async () => {
    fake.reset({
      report: [reportRow({ shopping: 10, expenses: -10, total: -10 })],
      syncedTransaction: [
        syncedRow(1, { userAmountOverride: 4 }),
        syncedRow(2),
        syncedRow(3, { userCategoryOverride: 'Groceries' }),
      ],
    });

    await run();

    expect(report()).toMatchObject({
      status: 'PENDING_APPROVAL',
      shopping: 14,
      groceries: 10,
      expenses: -24,
      total: -24,
    });
  });

  it('refreshes a draft in the same run that flips it', async () => {
    fake.reset({ report: [reportRow({ status: 'DRAFT' })], syncedTransaction: [syncedRow(1)] });

    await run();

    expect(report()).toMatchObject({ status: 'PENDING_APPROVAL', shopping: 10, total: -10 });
  });

  it('writes nothing when the totals are already right', async () => {
    const before = reportRow({ shopping: 10, expenses: -10, total: -10 });
    fake.reset({ report: [before], syncedTransaction: [syncedRow(1)] });

    await run();

    expect(report()).toEqual(before);
  });

  it.each([
    ['an approved report', { status: 'APPROVED' }],
    ['a manual report', { status: 'APPROVED', autoMaintainedAt: null, month: null, year: null }],
    ['a report without the auto-maintained mark', { autoMaintainedAt: null }],
    ["another user's report", { userId: 'user-2' }],
  ])('leaves %s alone', async (_label, overrides) => {
    const before = reportRow({ ...overrides, total: 99 });
    fake.reset({ report: [before], syncedTransaction: [syncedRow(1), syncedRow(2, { userId: 'user-2' })] });

    await run();

    expect(report()).toEqual(before);
  });

  it('does not touch a report approved between the check and the write', async () => {
    fake.reset({ report: [reportRow({ total: 99 })], syncedTransaction: [syncedRow(1)] });
    fake.onBeforeTransaction(() => Object.assign(report(), { status: 'APPROVED' }));

    await run();

    expect(report()).toMatchObject({ status: 'APPROVED', total: 99 });
  });

  it('keeps the totals when a removed bank took every row', async () => {
    const before = reportRow({ shopping: 10, expenses: -10, total: -10 });
    fake.reset({ report: [before] });

    await run();

    expect(report()).toEqual(before);
  });

  it('goes to zero when the user removed every row by hand', async () => {
    fake.reset({
      report: [reportRow({ shopping: 10, expenses: -10, total: -10 })],
      syncedTransaction: [syncedRow(1, { userSoftDeleted: true })],
    });

    await run();

    expect(report().shopping).toBe(0);
    expect(report().total).toBe(0);
  });

  it('creates no report for a past month that has none', async () => {
    fake.reset({ syncedTransaction: [syncedRow(1)] });

    await run();

    expect(fake.rows('report').map((r) => r.month)).toEqual([12]);
  });

  it('still updates the current draft when a pending month fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.reset({
      report: [reportRow({ total: 99 }), reportRow({ id: 'current', status: 'DRAFT', month: 12 })],
      syncedTransaction: [syncedRow(1), syncedRow(2, { date: '2025-12-05' })],
    });
    // Pending months come first, so only that one fails; the draft uses a transaction too.
    let transactions = 0;
    fake.onBeforeTransaction(() => {
      transactions += 1;
      if (transactions === 1) throw new Error('timeout');
    });

    await run();

    expect(report('current')).toMatchObject({ status: 'DRAFT', shopping: 10 });
    expect(logged).toHaveBeenCalledOnce();
  });
});
