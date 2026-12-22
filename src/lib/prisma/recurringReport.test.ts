import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { createRecurringReport, getRecurringTransactions } from './prismaFunctions';

const row = {
  account_id: 'acc-1',
  stream_id: 'stream-1',
  description: 'Rent',
  amount: 1500,
  last_date: '2024-01-31',
  frequency: 'MONTHLY',
};
const foreignFields = {
  id: 'chosen-id',
  userId: 'user-2',
  inflowReportId: 'foreign-report',
  outflowReportId: 'foreign-report',
  createdAt: '2020-01-01',
};

const recurringReport = { create: vi.fn(), findUnique: vi.fn() };
const recurringTransaction = { createMany: vi.fn() };
const mocks = {
  user: { findUnique: vi.fn() },
  recurringReport,
  $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run({ recurringReport, recurringTransaction })),
};
const prisma = mocks as unknown as PrismaClient;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.findUnique.mockResolvedValue({ id: 'user-1' });
  recurringReport.create.mockResolvedValue({ id: 'new-report' });
});

describe('createRecurringReport', () => {
  const report = {
    // Client totals that must be ignored.
    inflow: 999_999,
    outflow: 1,
    total: 999_998,
    inflowTransactions: [{ ...row, amount: 1000, ...foreignFields }],
    outflowTransactions: [{ ...row, ...foreignFields }],
  };

  it('stores only named fields, owned by the user and linked to the new report', async () => {
    expect(await createRecurringReport(prisma, report, 'Mine', 'me@example.com')).toEqual({ success: true });

    expect(recurringTransaction.createMany.mock.calls).toEqual([
      [{ data: [{ ...row, amount: 1000, userId: 'user-1', inflowReportId: 'new-report' }] }],
      [{ data: [{ ...row, userId: 'user-1', outflowReportId: 'new-report' }] }],
    ]);
  });

  it('computes the totals from the rows', async () => {
    await createRecurringReport(prisma, report, 'Mine', 'me@example.com');

    expect(recurringReport.create).toHaveBeenCalledExactlyOnceWith({
      data: { reportName: 'Mine', userId: 'user-1', inflow: 1000, outflow: 1500, total: -500 },
    });
  });
});

describe('getRecurringTransactions', () => {
  it('filters the report and both linked lists by user id', async () => {
    recurringReport.findUnique.mockResolvedValue(null);

    await getRecurringTransactions(prisma, 'user-1', 'report-1');

    expect(recurringReport.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'report-1', userId: 'user-1' },
      select: {
        inflowTransactions: { where: { userId: 'user-1' } },
        outflowTransactions: { where: { userId: 'user-1' } },
      },
    });
  });
});
