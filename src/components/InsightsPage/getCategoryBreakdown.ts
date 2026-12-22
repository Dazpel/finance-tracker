import type { Transaction } from "@generated/prisma/browser";
import { groupByReportCategory } from "../../utils/reportAmounts";

export interface CategoryBreakdown {
  category: string;
  amount: number;
  transactions: Transaction[];
  /** Share of the section's spending; null for a net refund, which has none. */
  percentage: number | null;
}

// Every category of the section that has transactions, highest amount first.
export const getCategoryBreakdown = (
  categories: string[],
  transactions: Transaction[]
): CategoryBreakdown[] => {
  const groups = Array.from(groupByReportCategory(transactions)).filter(([category]) =>
    categories.includes(category)
  );
  const spendingTotal = groups.reduce((sum, [, { amount }]) => sum + Math.max(amount, 0), 0);

  return groups
    .map(([category, group]) => ({
      category,
      ...group,
      percentage:
        group.amount < 0 ? null : spendingTotal > 0 ? (group.amount / spendingTotal) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
};
