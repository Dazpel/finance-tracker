import { describe, expect, it } from 'vitest';
import type { Transaction } from '@generated/prisma/browser';
import { getCategoryMonthlyData, getYAxisDomain } from './getCategoryMonthlyData';

const tx = (date: string, amount: number, ...category: string[]) => ({ date, amount, category }) as Transaction;

describe('getCategoryMonthlyData', () => {
  it('nets refunds per month and keeps months below zero', () => {
    const data = getCategoryMonthlyData(
      [
        tx('2026-02-01', -50, 'Shopping'),
        tx('2026-01-31', 100, 'shopping'),
        tx('2026-01-02', -30, 'Shopping'),
        tx('2026-01-02', 999, 'Car'),
      ],
      'shopping'
    );

    expect(data).toEqual([
      { month: 'Jan 2026', amount: 70, transactionCount: 2 },
      { month: 'Feb 2026', amount: -50, transactionCount: 1 },
    ]);
  });

  it('includes unknown categories under others, as the table does', () => {
    expect(getCategoryMonthlyData([tx('2026-01-02', 5, 'Travel')], 'others')).toHaveLength(1);
  });

  it('sums revenue by size', () => {
    const data = getCategoryMonthlyData([tx('2026-01-02', -10, 'Revenue'), tx('2026-01-03', 5, 'Revenue')], 'revenue');
    expect(data[0].amount).toBe(15);
  });
});

describe('getYAxisDomain', () => {
  const month = (amount: number) => ({ month: 'Jan 2026', amount, transactionCount: 1 });

  it.each([
    ['spending only', [100, 50], [0, 110]],
    ['a net refund month', [100, -50], [-55, 110]],
    ['net refunds only', [-50], [-55, 0]],
    ['nothing but zero', [0], [0, 100]],
  ])('covers %s', (_, amounts, [min, max]) => {
    const domain = getYAxisDomain(amounts.map(month));
    expect(domain[0]).toBeCloseTo(min);
    expect(domain[1]).toBeCloseTo(max);
  });
});
