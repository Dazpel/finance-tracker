import type { Transaction } from "@generated/prisma/browser";
import { getReportCategory, sumReportAmounts } from "../../utils/reportAmounts";
import type { MonthlyData } from "./types";

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const formatMonthKey = (monthKey: string): string => {
  const [year, month] = monthKey.split("-");
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
};

// A month's amount is negative when its refunds exceed its spending.
export const getCategoryMonthlyData = (
  transactions: Array<Transaction>,
  selectedCategory: string
): Array<MonthlyData> => {
  const monthlyGroups: { [key: string]: Array<Transaction> } = {};

  transactions.forEach((transaction) => {
    if (getReportCategory(transaction) !== selectedCategory) return;

    // `date` is a 'YYYY-MM-DD' string. new Date() parses it as UTC midnight,
    // and getMonth() then shifts the 1st into the previous month west of UTC.
    const monthKey = transaction.date.slice(0, 7);
    (monthlyGroups[monthKey] ??= []).push(transaction);
  });

  return Object.keys(monthlyGroups)
    .sort()
    .map((monthKey) => ({
      month: formatMonthKey(monthKey),
      amount: sumReportAmounts(monthlyGroups[monthKey]),
      transactionCount: monthlyGroups[monthKey].length,
    }));
};

// Always includes zero, with 10% of room beyond the highest and lowest month.
export const getYAxisDomain = (monthlyData: Array<MonthlyData>): [number, number] => {
  const amounts = monthlyData.map((d) => d.amount);
  const max = Math.max(0, ...amounts);
  const min = Math.min(0, ...amounts);

  if (max === 0 && min === 0) return [0, 100];
  return [min * 1.1, max * 1.1];
};
