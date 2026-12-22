import type { Totals } from '@lib/reports/draftReport';
import { toCents } from 'utils/reportAmounts';

const formatKey = (key: string) =>
  key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, ' $1');

// One sentence per total that changed from `first` to `second`.
export const compareTotals = (first: Totals, second: Totals): string[] =>
  (Object.keys(first) as Array<keyof Totals>).flatMap((key) => {
    const change = toCents(second[key] - first[key]);
    // Expenses are stored negative, so more spending is a lower number. Not
    // Math.abs: they are positive when refunds exceed the spending.
    const difference = key === 'expenses' ? -change : change;
    if (difference === 0) return [];

    const direction = difference > 0 ? 'increased' : 'decreased';
    return [`${formatKey(key)} ${direction} by $${Math.abs(difference).toFixed(2)}`];
  });
