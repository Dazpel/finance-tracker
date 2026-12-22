import { describe, expect, it, vi } from 'vitest';
import type { SyncedTransaction, Transaction } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { computeReportTotals } from '@lib/reports/draftReport';
import { recomputeFrozenReportTotals } from '@lib/reports/recomputeFrozenReportTotals';
import { getPieData } from '@components/PieChart/getPieData';
import { calculateFiftyThirtyTwenty } from './insights';

const tx = (amount: number, ...category: string[]) => ({ amount, category }) as Transaction;

const MIXED_ROWS = [
  tx(-3000, 'Revenue'),
  tx(25.1, 'revenue'), // positive revenue still counts as income
  tx(120.4, 'Groceries'),
  tx(-20.15, 'groceries'),
  tx(50, 'Shopping'),
  tx(-80.33, 'Shopping'), // net refund
  tx(33.33, 'Food and Drink'),
  tx(15.5, 'Travel'), // unknown
  tx(9.99), // no category
  tx(40, 'Car', 'Shopping'), // counted once, under Car
  tx(12, 'Shopping', 'Revenue'), // the first category decides
];

const frozenTotals = async (rows: Transaction[]) => {
  const update = vi.fn();
  const client = { transaction: { findMany: vi.fn().mockResolvedValue(rows) }, report: { update } };
  await recomputeFrozenReportTotals('report-1', client as never);
  return update.mock.calls[0][0].data;
};

describe('insights totals match the report', () => {
  it('matches computeReportTotals for the same rows', () => {
    const synced = MIXED_ROWS.map(
      ({ amount, category }) =>
        ({ amount, category, name: 'Merchant', userCategoryOverride: category[0] ?? 'Others' }) as SyncedTransaction
    );
    const report = computeReportTotals(synced);
    const insights = calculateFiftyThirtyTwenty(MIXED_ROWS);

    expect(insights.revenue).toBeCloseTo(report.revenue, 2);
    expect(insights.expenses).toBe(-report.expenses);
    expect(insights.savings).toBe(report.total);
  });

  it('matches the stored totals of an approved report, per category too', async () => {
    const report = await frozenTotals(MIXED_ROWS);
    const insights = calculateFiftyThirtyTwenty(MIXED_ROWS);
    const amounts = Object.fromEntries(getPieData(MIXED_ROWS).legend.map((d) => [d.category, d.amount]));

    expect(insights.revenue).toBeCloseTo(report.revenue, 2);
    expect(insights.expenses).toBe(-report.expenses);
    expect(amounts.groceries).toBeCloseTo(report.groceries, 2);
    expect(amounts.shopping).toBeCloseTo(report.shopping, 2);
    expect(amounts['food & drink']).toBeCloseTo(report.foodAndDrink, 2);
    expect(amounts.car).toBeCloseTo(report.car, 2);
    expect(amounts.others).toBeCloseTo(report.others, 2);
  });
});

describe('calculateFiftyThirtyTwenty', () => {
  it.each([
    ['smaller than', -40, 60],
    ['equal to', -100, 0],
    ['larger than', -130, -30],
  ])('subtracts a refund %s the spending', (_, refund, expected) => {
    const summary = calculateFiftyThirtyTwenty([
      tx(-1000, 'Revenue'),
      tx(100, 'Groceries'),
      tx(refund, 'Groceries'),
    ]);

    expect(summary.needs).toBe(expected);
    expect(summary.expenses).toBe(expected);
    expect(summary.savings).toBe(1000 - expected);
    expect(summary.needsPercent).toBeCloseTo(expected / 10);
  });

  it('leaves percentages at zero without revenue', () => {
    const summary = calculateFiftyThirtyTwenty([tx(100, 'Groceries'), tx(-150, 'Shopping')]);

    expect(summary).toEqual({
      revenue: 0,
      expenses: -50,
      needs: 100,
      wants: -150,
      savings: 50,
      needsPercent: 0,
      wantsPercent: 0,
      savingsPercent: 0,
    });
  });

  it('returns zeros for no transactions', () => {
    expect(Object.values(calculateFiftyThirtyTwenty([])).every((value) => Object.is(value, 0))).toBe(true);
  });
});
