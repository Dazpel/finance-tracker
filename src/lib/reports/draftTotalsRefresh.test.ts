import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('./testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: fake.client, fake };
});

import { Prisma } from '@generated/prisma/client';
import * as prismaModule from '@lib/prisma/prismaClient';
import { upsertCurrentMonthDraftReport } from './draftReport';
import type { createFakePrisma } from './testing/fakePrisma';
import { reportRow, syncedRow, USER_ID } from './testing/fixtures';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };
const NOW = new Date('2025-11-20T12:00:00.000Z');

const report = () => fake.rows('report')[0];
const synced = (n: number) => fake.rows('syncedTransaction').find((row) => row.id === `row-${n}`)!;
const run = () => upsertCurrentMonthDraftReport(USER_ID, NOW);

describe('draft totals', () => {
  beforeEach(() => {
    fake.reset({
      report: [reportRow({ status: 'DRAFT' })],
      syncedTransaction: [syncedRow(1), syncedRow(2)],
    });
  });

  // The fake does not model locks, so the order of the calls is what proves this.
  it('reads the rows only after it holds the report lock', async () => {
    await run();
    const calls = fake.calls();

    expect(calls.slice(calls.indexOf('BEGIN') + 1)).toEqual([
      'report.updateMany',
      'syncedTransaction.findMany',
      'report.updateMany',
    ]);
    expect(calls.slice(0, calls.indexOf('BEGIN'))).not.toContain('syncedTransaction.findMany');
  });

  it('includes an edit that landed just before the lock', async () => {
    fake.onBeforeTransaction(() => Object.assign(synced(2), { userCategoryOverride: 'Groceries' }));

    await run();

    expect(report()).toMatchObject({ status: 'DRAFT', shopping: 10, groceries: 10, total: -20, autoMaintainedAt: NOW });
  });

  it('leaves the report alone when it stopped being a draft', async () => {
    fake.onBeforeTransaction(() => Object.assign(report(), { status: 'APPROVED', total: 99 }));

    await run();

    expect(report()).toMatchObject({ status: 'APPROVED', total: 99, shopping: 0 });
  });

  it('creates the draft when the month has none', async () => {
    fake.reset({ syncedTransaction: [syncedRow(1)] });

    await run();

    expect(report()).toMatchObject({ status: 'DRAFT', month: 11, year: 2025, shopping: 10 });
  });

  it('refreshes the previous month when the current one fails, and still reports the error', async () => {
    fake.reset({
      report: [
        reportRow({ id: 'previous', status: 'DRAFT' }),
        reportRow({ id: 'current', status: 'DRAFT', month: 12 }),
      ],
      syncedTransaction: [syncedRow(1)],
    });
    let transactions = 0;
    fake.onBeforeTransaction(() => {
      transactions += 1;
      if (transactions === 1) throw new Error('timeout');
    });

    await expect(upsertCurrentMonthDraftReport(USER_ID, new Date('2025-12-03T12:00:00.000Z'))).rejects.toThrow('timeout');

    expect(report()).toMatchObject({ id: 'previous', shopping: 10, total: -10 });
  });

  it.each([
    ['looked up', 'findFirst'],
    ['created', 'create'],
  ] as const)('refreshes the previous month when the current one cannot be %s', async (_label, method) => {
    fake.reset({ report: [reportRow({ id: 'previous', status: 'DRAFT' })], syncedTransaction: [syncedRow(1)] });
    vi.spyOn(prismaModule.default.report, method).mockImplementationOnce(() => {
      throw new Error('timeout');
    });

    await expect(upsertCurrentMonthDraftReport(USER_ID, new Date('2025-12-03T12:00:00.000Z'))).rejects.toThrow('timeout');

    expect(report()).toMatchObject({ id: 'previous', shopping: 10, total: -10 });
  });

  it('refreshes the draft that another run created first, with the latest rows', async () => {
    fake.reset({ syncedTransaction: [syncedRow(1)] });
    vi.spyOn(prismaModule.default.report, 'create').mockImplementationOnce(() => {
      fake.rows('report').push(reportRow({ status: 'DRAFT', shopping: 99 }));
      fake.rows('syncedTransaction').push(syncedRow(2));
      throw new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' });
    });

    await run();

    expect(fake.rows('report')).toHaveLength(1);
    expect(report()).toMatchObject({ shopping: 20, total: -20 });
  });
});
