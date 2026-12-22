import { describe, it, expect } from 'vitest';
import { buildReportCardData } from './reportCardData';
import type { TransactionWithNotes } from './types';

const tx = (transaction_id: string, amount: number) => ({ transaction_id, amount }) as TransactionWithNotes;

describe('buildReportCardData', () => {
  it('sums selected categories and nets the total', () => {
    const data = buildReportCardData(
      {
        a: new Set(['groceries']),
        b: new Set(['revenue']),
        c: new Set(['car']),
      },
      [tx('a', 10.4), tx('b', -100), tx('c', 5)]
    );

    expect(data.groceries).toBe(10.4);
    expect(data.revenue).toBe(-100);
    expect(data.expenses).toBe(-15.4);
    expect(data.total).toBeCloseTo(84.6);
  });

  it('adds to the total when refunds exceed spending, like the server', () => {
    const data = buildReportCardData({ a: new Set(['others']) }, [tx('a', -4.22)]);
    expect(data.expenses).toBe(4.22);
    expect(data.total).toBe(4.22);
  });

  it('counts every revenue row by size, like the server', () => {
    const data = buildReportCardData(
      { a: new Set(['revenue']), b: new Set(['revenue']), c: new Set(['groceries']) },
      [tx('a', -100), tx('b', 25), tx('c', 10)]
    );
    expect(data.revenue).toBe(-125);
    expect(data.total).toBe(115);
  });

  it('ignores unrecognized categories', () => {
    const data = buildReportCardData({ a: new Set(['travel']) }, [tx('a', 10)]);
    expect(data.expenses === 0).toBe(true);
    expect(data.total).toBe(0);
  });
});
