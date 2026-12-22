import type { Prisma } from '@generated/prisma/client';
import type { Totals } from '@lib/reports/draftReport';

// Display order of the report card rows.
export const REPORT_TOTAL_KEYS = [
  'foodAndDrink',
  'billsAndUtilities',
  'car',
  'entertainment',
  'groceries',
  'charity',
  'healthAndWellness',
  'personal',
  'shopping',
  'feesAndAdjustments',
  'others',
  'revenue',
  'expenses',
  'total',
] as const satisfies ReadonlyArray<keyof Totals>;

export const REPORT_TOTALS_SELECT = {
  foodAndDrink: true,
  billsAndUtilities: true,
  car: true,
  entertainment: true,
  groceries: true,
  charity: true,
  healthAndWellness: true,
  personal: true,
  shopping: true,
  feesAndAdjustments: true,
  others: true,
  revenue: true,
  expenses: true,
  total: true,
} satisfies Record<keyof Totals, true>;

export const REPORT_SUMMARY_SELECT = {
  id: true,
  reportName: true,
  reportType: true,
  status: true,
  month: true,
  year: true,
  createdAt: true,
  updatedAt: true,
  ...REPORT_TOTALS_SELECT,
} satisfies Prisma.ReportSelect;

export const RECURRING_REPORT_SUMMARY_SELECT = {
  id: true,
  reportName: true,
  inflow: true,
  outflow: true,
  createdAt: true,
} satisfies Prisma.RecurringReportSelect;
