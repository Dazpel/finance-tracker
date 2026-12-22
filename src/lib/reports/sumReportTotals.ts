import type { Totals } from '@lib/reports/draftReport';

export const TOTALS_KEYS: (keyof Totals)[] = [
  'foodAndDrink',
  'billsAndUtilities',
  'car',
  'entertainment',
  'groceries',
  'healthAndWellness',
  'personal',
  'shopping',
  'feesAndAdjustments',
  'others',
  'revenue',
  'charity',
  'expenses',
  'total',
];

// Pure. Field-wise sum of stored report totals (annual = sum of its months),
// rounded to cents so float drift never reaches the Report row.
export const sumReportTotals = (reports: Totals[]): Totals => {
  const sum = {} as Totals;

  for (const key of TOTALS_KEYS) {
    const raw = reports.reduce((acc, report) => acc + (report[key] ?? 0), 0);
    sum[key] = Number(raw.toFixed(2));
  }

  return sum;
};
