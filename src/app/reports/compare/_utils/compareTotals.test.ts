import { describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { emptyTotals } from '@lib/reports/draftReport';
import { compareTotals } from './compareTotals';

describe('compareTotals', () => {
  it('compares spending and skips equal totals', () => {
    expect(
      compareTotals({ ...emptyTotals(), car: 10, expenses: -10 }, { ...emptyTotals(), car: 25, expenses: -25 })
    ).toEqual(['Car increased by $15.00', 'Expenses increased by $15.00']);
  });

  it('reads positive expenses as a net refund, not as spending', () => {
    expect(
      compareTotals({ ...emptyTotals(), expenses: -100 }, { ...emptyTotals(), expenses: 100 })
    ).toEqual(['Expenses decreased by $200.00']);
  });
});
