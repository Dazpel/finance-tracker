import type { Transaction } from '@generated/prisma/browser';
import { normalizeCategory } from '@lib/reports/normalizeCategory';

export const REVENUE_CATEGORY = 'revenue';

type CategorizedAmount = Pick<Transaction, 'amount' | 'category'>;

export type CategoryGroup<T> = { amount: number; transactions: T[] };

// Same rounding as the stored report totals. Also turns float dust and -0 into 0.
export const toCents = (value: number): number => Number(value.toFixed(2)) + 0;

// The one category a report counts the row under, as a `defaultCategories` value.
// Only the first entry counts, and unknown or missing ones are "others".
export const getReportCategory = ({ category }: Pick<Transaction, 'category'>): string =>
  normalizeCategory(category?.[0]).toLowerCase();

// What the row adds to its category, as in recomputeFrozenReportTotals: revenue
// by size, everything else signed, so a refund (negative) reduces spending.
export const getReportAmount = (transaction: CategorizedAmount): number =>
  getReportCategory(transaction) === REVENUE_CATEGORY ? Math.abs(transaction.amount) : transaction.amount;

export const sumReportAmounts = (transactions: CategorizedAmount[]): number =>
  toCents(transactions.reduce((sum, transaction) => sum + getReportAmount(transaction), 0));

// Only categories that have transactions are present.
export const groupByReportCategory = <T extends CategorizedAmount>(
  transactions: T[]
): Map<string, CategoryGroup<T>> => {
  const rows = new Map<string, T[]>();
  for (const transaction of transactions) {
    const category = getReportCategory(transaction);
    const group = rows.get(category);
    if (group) group.push(transaction);
    else rows.set(category, [transaction]);
  }

  return new Map(
    Array.from(rows, ([category, group]) => [
      category,
      { amount: sumReportAmounts(group), transactions: group },
    ])
  );
};
