import { defaultCategories, defaultCategorieToValueObject } from 'utils/constants';
import { CategoryValues, TransactionWithNotes } from 'utils/types';

export type ReportCardData = CategoryValues & { expenses: number; total: number };

// Client-side preview of the report totals shown in <ReportCard>. Display only:
// the server recomputes and stores the real totals from the transactions, so
// nothing here is sent to the API. `selectedKeys` maps transaction_id to the
// single selected category (the TransactionsTable selection state).
export const buildReportCardData = (
  selectedKeys: object,
  transactions: TransactionWithNotes[]
): ReportCardData => {
  const categoryValues: CategoryValues = { ...defaultCategorieToValueObject };
  let totalExpenses = 0;

  for (const [transactionId, keys] of Object.entries(selectedKeys as Record<string, Set<string>>)) {
    const category = keys.values().next().value as keyof CategoryValues;
    if (!defaultCategories.includes(category)) continue;

    const amount = transactions.find((t) => t.transaction_id === transactionId)?.amount || 0;
    if (category === 'revenue') {
      // By size, like the server: a money-out row marked as revenue still adds to it.
      // Kept negative, the direction money in has here.
      categoryValues.revenue -= Math.abs(amount);
      continue;
    }
    categoryValues[category] += amount;
    totalExpenses += amount;
  }

  return {
    ...categoryValues,
    expenses: -Number(totalExpenses.toFixed(2)),
    // Not Math.abs(totalExpenses): when refunds exceed spending the sum is negative
    // and adds to the total, as in finalizeReportTotals on the server.
    total: Number((Math.abs(categoryValues.revenue) - totalExpenses).toFixed(2)),
  };
};
