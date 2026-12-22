import { Transaction } from "@generated/prisma/browser";
import {
  fiftyThirtyTwentyCategories,
  fiftyThirtyTwentyTargets,
} from "./constants";
import {
  REVENUE_CATEGORY,
  getReportAmount,
  getReportCategory,
  toCents,
} from "./reportAmounts";

export interface FiftyThirtyTwentySummary {
  revenue: number;
  expenses: number;
  needs: number;
  wants: number;
  savings: number;
  needsPercent: number;
  wantsPercent: number;
  savingsPercent: number;
}

// Same revenue and expenses as the report made of these rows, with spending
// positive: `expenses`, `needs` and `wants` are negative when refunds exceed it.
export const calculateFiftyThirtyTwenty = (
  transactions: Array<Transaction> = []
): FiftyThirtyTwentySummary => {
  const totals = { revenue: 0, expenses: 0, needs: 0, wants: 0 };

  for (const transaction of transactions) {
    const category = getReportCategory(transaction);
    const amount = getReportAmount(transaction);

    if (category === REVENUE_CATEGORY) {
      totals.revenue += amount;
      continue;
    }

    totals.expenses += amount;

    if (fiftyThirtyTwentyCategories.needs.includes(category)) {
      totals.needs += amount;
    } else {
      // Unknown categories count as "others", which is part of wants.
      totals.wants += amount;
    }
  }

  const revenue = toCents(totals.revenue);
  const expenses = toCents(totals.expenses);
  const needs = toCents(totals.needs);
  const wants = toCents(totals.wants);
  const savings = toCents(revenue - expenses);
  // Revenue is never negative; without any there is nothing to take a share of.
  const percentOfRevenue = (amount: number) => (revenue > 0 ? (amount / revenue) * 100 : 0);

  return {
    revenue,
    expenses,
    needs,
    wants,
    savings,
    needsPercent: percentOfRevenue(needs),
    wantsPercent: percentOfRevenue(wants),
    savingsPercent: percentOfRevenue(savings),
  };
};

export { fiftyThirtyTwentyTargets };

