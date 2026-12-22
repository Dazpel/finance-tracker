import type { Transaction } from "@generated/prisma/browser";
import { defaultCategories } from "../../utils/constants";
import { REVENUE_CATEGORY, groupByReportCategory } from "../../utils/reportAmounts";
import { categoryColors } from "./constants";
import type { CategoryData, PieData } from "./types";

// The pie splits up spending, so revenue is listed in the legend without a slice.
// So is a net refund: a slice cannot be negative.
export const getPieData = (transactions: Array<Transaction>): PieData => {
  const groups = groupByReportCategory(transactions);

  const isSlice = (category: string, amount: number) =>
    category !== REVENUE_CATEGORY && amount > 0;

  const slicesTotal = Array.from(groups).reduce(
    (sum, [category, { amount }]) => (isSlice(category, amount) ? sum + amount : sum),
    0
  );

  const legend: Array<CategoryData> = Array.from(groups, ([category, { amount }]) => ({
    category,
    amount,
    percentage: isSlice(category, amount) ? (amount / slicesTotal) * 100 : null,
    // By fixed position, so a category keeps its color whatever else is shown.
    color: categoryColors[defaultCategories.indexOf(category) % categoryColors.length],
  })).sort((a, b) => {
    // Revenue first, then by amount descending
    if (a.category === REVENUE_CATEGORY) return -1;
    if (b.category === REVENUE_CATEGORY) return 1;
    return b.amount - a.amount;
  });

  return { legend, slices: legend.filter((data) => data.percentage !== null) };
};
