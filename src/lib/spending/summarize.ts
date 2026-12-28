import { categoryToReportKey } from '@lib/reports/draftReport';
import { monthKeyOf } from './months';
import type {
  SpendingSummary,
  SummaryGroup,
  SummaryGroupBy,
  SummaryOptions,
  TransactionKind,
} from './summaryTypes';
import type { EffectiveTransaction } from './types';

export const toKind = (row: Pick<EffectiveTransaction, 'category' | 'amount'>): TransactionKind => {
  if (categoryToReportKey(row.category) === 'revenue') return 'income';
  return row.amount >= 0 ? 'expense' : 'refund';
};

// Adding 0 turns -0 into 0.
const roundToCents = (value: number) => Number(value.toFixed(2)) + 0;

const groupKeyOf = (row: EffectiveTransaction, groupBy: SummaryGroupBy): string => {
  switch (groupBy) {
    case 'category':
      return row.category;
    case 'merchant':
      return row.merchant?.trim() || row.name.trim();
    case 'month':
      return monthKeyOf(row.date);
  }
};

const byKey = (a: SummaryGroup, b: SummaryGroup) => {
  if (a.key === b.key) return 0;
  return a.key < b.key ? -1 : 1;
};

const byAmountThenKey = (a: SummaryGroup, b: SummaryGroup) => b.amount - a.amount || byKey(a, b);

// Keys match case-insensitively; the first spelling seen is the one shown.
const groupRows = (rows: EffectiveTransaction[], groupBy: SummaryGroupBy): SummaryGroup[] => {
  const groups = new Map<string, SummaryGroup>();
  for (const row of rows) {
    const key = groupKeyOf(row, groupBy);
    const group = groups.get(key.toLowerCase()) ?? { key, amount: 0, count: 0 };
    group.amount += row.amount;
    group.count += 1;
    groups.set(key.toLowerCase(), group);
  }
  return [...groups.values()].map((group) => ({ ...group, amount: roundToCents(group.amount) }));
};

// Follows computeReportTotals: a negative row in an expense category lowers that
// category, and only Revenue is income. Groups cover the expense side only.
// Months are chronological and never truncated; other groups are the top N by amount.
export function summarizeSpending(rows: EffectiveTransaction[], { groupBy, topN }: SummaryOptions): SpendingSummary {
  const incomeRows = rows.filter((row) => toKind(row) === 'income');
  const expenseRows = rows.filter((row) => toKind(row) !== 'income');
  const groups = groupRows(expenseRows, groupBy);

  return {
    expenses: roundToCents(expenseRows.reduce((sum, row) => sum + row.amount, 0)),
    income: roundToCents(incomeRows.reduce((sum, row) => sum + Math.abs(row.amount), 0)),
    groups: groupBy === 'month' ? groups.sort(byKey) : groups.sort(byAmountThenKey).slice(0, topN),
  };
}
