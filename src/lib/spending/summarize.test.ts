import { describe, expect, it, vi } from 'vitest';

// The summary imports the report code, which loads the Prisma client.
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import type { SyncedTransaction } from '@generated/prisma/client';
import { categoryToReportKey, computeReportTotals } from '@lib/reports/draftReport';
import { syncedRow } from '@lib/reports/testing/fixtures';
import { filterLiveRows } from './filterLive';
import { summarizeSpending, toKind } from './summarize';
import { fromLiveRow } from './toEffective';
import type { EffectiveTransaction } from './types';

const row = (overrides: Partial<EffectiveTransaction> = {}): EffectiveTransaction => ({
  id: 'row-1',
  transactionId: 'tx-1',
  date: '2026-01-15',
  name: 'Corner Shop',
  merchant: null,
  institution: null,
  pending: false,
  category: 'Groceries',
  amount: 10,
  source: 'live',
  ...overrides,
});

describe('toKind', () => {
  it.each([
    ['expense', 'Groceries', 10],
    ['expense', 'Groceries', 0],
    ['refund', 'Groceries', -10],
    ['income', 'Revenue', -10],
    ['income', 'Revenue', 10],
  ])('is %s for %s with amount %d', (kind, category, amount) => {
    expect(toKind(row({ category, amount }))).toBe(kind);
  });
});

describe('summarizeSpending', () => {
  it('returns zeros and no groups for no rows', () => {
    expect(summarizeSpending([], { groupBy: 'category', topN: 5 })).toEqual({ expenses: 0, income: 0, groups: [] });
  });

  it('agrees with computeReportTotals on the same live rows', () => {
    const live = (n: number, overrides: Record<string, unknown>) =>
      syncedRow(n, { pending: false, pending_transaction_id: null, ...overrides }) as unknown as SyncedTransaction;
    const rows = filterLiveRows([
      live(1, { userCategoryOverride: 'Groceries', amount: 80.25 }),
      live(2, { userCategoryOverride: 'Groceries', amount: -20.1 }),
      live(3, { userCategoryOverride: 'Revenue', amount: -1500.5 }),
      live(4, { userCategoryOverride: 'Shopping', amount: 100, userAmountOverride: 35.75 }),
      live(5, { userCategoryOverride: null, amount: 12.5 }),
      live(6, { userCategoryOverride: 'Car', amount: 99, pending: true }),
      live(7, { userCategoryOverride: 'Car', amount: 101, pending_transaction_id: 'tx-6' }),
      live(8, { amount: 500, userSoftDeleted: true }),
      live(9, { userCategoryOverride: 'Revenue', amount: 40.25 }),
    ]);
    const totals = computeReportTotals(rows);

    const summary = summarizeSpending(
      rows.map((r) => fromLiveRow(r, null)),
      { groupBy: 'category', topN: 20 }
    );

    expect(rows).toHaveLength(7);
    expect(summary.income).toBe(totals.revenue);
    expect(summary.expenses).toBe(-totals.expenses);
    expect(summary.groups.map((g) => g.key)).toEqual(['Car', 'Groceries', 'Shopping']);
    for (const group of summary.groups) {
      expect(group.amount).toBeCloseTo(totals[categoryToReportKey(group.key)], 2);
    }
  });

  it('nets a refund against its category and leaves income out of the groups', () => {
    const rows = [
      row({ amount: 50 }),
      row({ amount: -15 }),
      row({ category: 'Revenue', amount: -1000 }),
      row({ category: 'Shopping', amount: -5 }),
    ];

    expect(summarizeSpending(rows, { groupBy: 'category', topN: 5 })).toEqual({
      expenses: 30,
      income: 1000,
      groups: [
        { key: 'Groceries', amount: 35, count: 2 },
        { key: 'Shopping', amount: -5, count: 1 },
      ],
    });
  });

  it('groups merchants ignoring case and outer spaces, falling back to the name', () => {
    const rows = [
      row({ merchant: ' Amazon ', name: 'AMZN 1', amount: 10 }),
      row({ merchant: 'AMAZON', name: 'AMZN 2', amount: 20 }),
      row({ merchant: null, name: 'amazon', amount: 5 }),
      row({ merchant: '  ', name: 'Bakery', amount: 7 }),
    ];

    expect(summarizeSpending(rows, { groupBy: 'merchant', topN: 5 }).groups).toEqual([
      { key: 'Amazon', amount: 35, count: 3 },
      { key: 'Bakery', amount: 7, count: 1 },
    ]);
  });

  it('truncates after sorting by amount, without changing the totals', () => {
    const rows = [
      row({ name: 'Small', amount: 1 }),
      row({ name: 'Large', amount: 30 }),
      row({ name: 'Medium', amount: 20 }),
    ];
    const summary = summarizeSpending(rows, { groupBy: 'merchant', topN: 2 });

    expect(summary.groups.map((g) => g.key)).toEqual(['Large', 'Medium']);
    expect(summary.expenses).toBe(51);
  });

  it('breaks ties by key, comparing the rounded amounts', () => {
    const rows = [
      row({ name: 'Beta', amount: 0.1 }),
      row({ name: 'Beta', amount: 0.2 }),
      row({ name: 'Alpha', amount: 0.3 }),
    ];

    expect(summarizeSpending(rows, { groupBy: 'merchant', topN: 5 }).groups.map((g) => g.key)).toEqual([
      'Alpha',
      'Beta',
    ]);
  });

  it('lists months in order and does not truncate them', () => {
    const rows = [
      row({ date: '2026-02-01', amount: 5 }),
      row({ date: '2025-12-31', amount: 1 }),
      row({ date: '2026-01-10', amount: 90 }),
      row({ date: '2026-02-28', amount: 6 }),
    ];

    expect(summarizeSpending(rows, { groupBy: 'month', topN: 1 }).groups).toEqual([
      { key: '2025-12', amount: 1, count: 1 },
      { key: '2026-01', amount: 90, count: 1 },
      { key: '2026-02', amount: 11, count: 2 },
    ]);
  });

  it('rounds only the final sums', () => {
    const tenths = Array.from({ length: 1000 }, () => row({ amount: 0.1 }));
    const fractions = Array.from({ length: 10 }, () => row({ name: 'Fraction', amount: 0.004 }));

    expect(summarizeSpending([...tenths, ...fractions], { groupBy: 'merchant', topN: 5 })).toEqual({
      expenses: 100.04,
      income: 0,
      groups: [
        { key: 'Corner Shop', amount: 100, count: 1000 },
        { key: 'Fraction', amount: 0.04, count: 10 },
      ],
    });
  });

  it('never returns negative zero', () => {
    const { expenses, groups } = summarizeSpending([row({ amount: -0.001 })], { groupBy: 'category', topN: 5 });

    expect(expenses).toBe(0);
    expect(groups[0].amount).toBe(0);
  });
});
