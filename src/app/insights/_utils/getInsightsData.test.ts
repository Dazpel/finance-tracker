import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, findReport, findFirstTransaction, findTransactions, findSynced } = vi.hoisted(() => ({
  getUser: vi.fn(),
  findReport: vi.fn(),
  findFirstTransaction: vi.fn(),
  findTransactions: vi.fn(),
  findSynced: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({ getAuthorizedSessionUser: getUser }));
vi.mock('@lib/prisma/prismaClient', () => ({
  default: {
    report: { findFirst: findReport },
    transaction: { findFirst: findFirstTransaction, findMany: findTransactions },
    syncedTransaction: { findMany: findSynced },
  },
}));

import { computeReportTotals } from '@lib/reports/draftReport';
import { syncedRow } from '@lib/reports/testing/fixtures';
import type { SyncedTransaction, Transaction } from '@generated/prisma/client';
import { calculateFiftyThirtyTwenty } from 'utils/insights';
import { getInsightsData } from './getInsightsData';

const REPORT_ID = '3f0c1a52-8a5e-4c1b-9d59-0d3c5a7f1e11';

describe('getInsightsData', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getUser.mockResolvedValue({ id: 'user-1', email: 'a@b.c' });
    findFirstTransaction.mockResolvedValue({ date: '2023-01-01' });
    findReport.mockResolvedValue({ reportName: 'January' });
    findTransactions.mockResolvedValue([]);
  });

  it('reads nothing without an authorized user', async () => {
    getUser.mockResolvedValue(null);

    const result = await getInsightsData({ reportId: REPORT_ID, reportType: 'MONTHLY' });

    expect(result).toEqual({ status: 'unauthorized' });
    expect(findReport).not.toHaveBeenCalled();
    expect(findFirstTransaction).not.toHaveBeenCalled();
    expect(findTransactions).not.toHaveBeenCalled();
  });

  it.each(['01/05/24', ''])('falls back to the current year for the date "%s"', async (date) => {
    findFirstTransaction.mockResolvedValue({ date });

    expect(await getInsightsData({})).toMatchObject({ earliestYear: new Date().getFullYear() });
  });

  it('loads no report when none is requested', async () => {
    const result = await getInsightsData({});

    expect(result).toEqual({ status: 'ok', earliestYear: 2023, report: undefined });
    expect(findReport).not.toHaveBeenCalled();
  });

  it('scopes a monthly report and its transactions by user', async () => {
    const result = await getInsightsData({ reportId: REPORT_ID, reportType: 'MONTHLY' });

    expect(findReport.mock.calls[0][0].where).toEqual({
      id: REPORT_ID,
      userId: 'user-1',
      reportType: 'MONTHLY',
    });
    expect(findTransactions.mock.calls[0][0].where).toEqual({ userId: 'user-1', reportId: REPORT_ID });
    expect(result).toMatchObject({ report: { status: 'ok', reportName: 'January' } });
  });

  it.each(['DRAFT', 'PENDING_APPROVAL'])('uses the live rows its totals count for a %s month', async (status) => {
    const rows = [
      syncedRow(1, { userAmountOverride: 7 }),
      syncedRow(2, { userCategoryOverride: 'Revenue', amount: -100 }),
      syncedRow(3, { category: ['Payment', 'Credit Card'], amount: 900 }),
    ];
    findReport.mockResolvedValue({ reportName: 'November', status, month: 11, year: 2025 });
    findSynced.mockResolvedValue(rows);

    const result = await getInsightsData({ reportId: REPORT_ID, reportType: 'MONTHLY' });

    expect(findSynced.mock.calls[0][0].where).toMatchObject({ userId: 'user-1', userSoftDeleted: false });
    expect(findTransactions).not.toHaveBeenCalled();
    const transactions = result.status === 'ok' && result.report?.status === 'ok' ? result.report.transactions : [];
    const { revenue, expenses } = calculateFiftyThirtyTwenty(transactions as Transaction[]);
    const totals = computeReportTotals(rows as unknown as SyncedTransaction[]);
    expect({ revenue, expenses: -expenses }).toEqual({ revenue: totals.revenue, expenses: totals.expenses });
    expect(totals.expenses).toBe(-7);
  });

  it('scopes the child reports of an annual report by user', async () => {
    await getInsightsData({ reportId: REPORT_ID, reportType: 'ANNUAL' });

    expect(findTransactions.mock.calls[0][0].where).toEqual({
      userId: 'user-1',
      report: { parentReportId: REPORT_ID, userId: 'user-1' },
    });
  });

  it.each([
    ['malformed id', { reportId: 'nope', reportType: 'MONTHLY' }],
    ['empty id', { reportId: '', reportType: 'MONTHLY' }],
    ['repeated id', { reportId: [REPORT_ID, REPORT_ID], reportType: 'MONTHLY' }],
    ['unknown type', { reportId: REPORT_ID, reportType: 'WEEKLY' }],
    ['missing type', { reportId: REPORT_ID }],
  ])('answers not-found without a report query for a %s', async (_, params) => {
    const result = await getInsightsData(params);

    expect(result).toEqual({ status: 'ok', earliestYear: 2023, report: { status: 'not-found' } });
    expect(findReport).not.toHaveBeenCalled();
    expect(findTransactions).not.toHaveBeenCalled();
  });

  it('answers a missing or not-owned report exactly like a malformed id', async () => {
    findReport.mockResolvedValue(null);

    const result = await getInsightsData({ reportId: REPORT_ID, reportType: 'MONTHLY' });

    expect(result).toEqual(await getInsightsData({ reportId: 'nope', reportType: 'MONTHLY' }));
    expect(findTransactions).not.toHaveBeenCalled();
  });

  it('returns a bare error status when the database fails', async () => {
    findReport.mockRejectedValue(new Error('secret detail'));

    await expect(getInsightsData({ reportId: REPORT_ID, reportType: 'MONTHLY' })).resolves.toEqual({
      status: 'error',
    });
  });
});
