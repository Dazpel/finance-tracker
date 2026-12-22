import type { Totals } from './draftReport';
import { REPORT_TOTAL_KEYS } from './ownedReports/constants';

const toCents = (value: number) => Math.round(value * 100);

// Pure. Compares in cents, category by category. Keys missing from `partial` are
// not compared.
export const isSameTotals = (partial: Partial<Totals>, totals: Totals): boolean =>
  REPORT_TOTAL_KEYS.every((key) => {
    const value = partial[key];
    return value === undefined || toCents(value) === toCents(totals[key]);
  });

// Pure. True when a report that has totals lost every row they came from, which
// happens when a bank connection is removed. `rowCount` must include rows the user
// removed by hand: those still exist, and a total of zero is then correct.
export const hasLostAllRows = (storedTotals: Totals, rowCount: number): boolean =>
  rowCount === 0 && REPORT_TOTAL_KEYS.some((key) => toCents(storedTotals[key]) !== 0);
