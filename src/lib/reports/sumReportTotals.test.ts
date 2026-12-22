import { describe, it, expect } from 'vitest';
import type { Totals } from './draftReport';
import { sumReportTotals, TOTALS_KEYS } from './sumReportTotals';

const totals = (overrides: Partial<Totals> = {}): Totals => ({
  ...(Object.fromEntries(TOTALS_KEYS.map((k) => [k, 0])) as Totals),
  ...overrides,
});

describe('sumReportTotals', () => {
  it('sums every field and rounds to cents', () => {
    const result = sumReportTotals([
      totals({ groceries: 0.1, revenue: 1000, expenses: -0.1, total: 999.9 }),
      totals({ groceries: 0.2, revenue: 500, expenses: -0.2, total: 499.8 }),
    ]);

    expect(result.groceries).toBe(0.3);
    expect(result.revenue).toBe(1500);
    expect(result.expenses).toBe(-0.3);
    expect(result.total).toBe(1499.7);
    expect(result.car).toBe(0);
  });

  it('returns zeros for no reports', () => {
    expect(sumReportTotals([])).toEqual(totals());
  });
});
