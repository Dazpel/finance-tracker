import { useMemo } from "react";
import { 
  UseCategoryMonthlyDataProps, 
  CategoryMonthlyDataResult 
} from "./types";
import { toCents } from "../../utils/reportAmounts";
import { getCategoryMonthlyData } from "./getCategoryMonthlyData";

export const useCategoryMonthlyData = ({
  transactions,
  selectedCategory,
}: UseCategoryMonthlyDataProps): CategoryMonthlyDataResult => {
  const monthlyData = useMemo(
    () => getCategoryMonthlyData(transactions, selectedCategory),
    [transactions, selectedCategory]
  );

  const totalAmount = useMemo(
    () => toCents(monthlyData.reduce((sum, d) => sum + d.amount, 0)),
    [monthlyData]
  );

  const totalTransactions = useMemo(() => 
    monthlyData.reduce((sum, d) => sum + d.transactionCount, 0), 
    [monthlyData]
  );

  const monthsWithActivity = useMemo(() => monthlyData.length, [monthlyData]);

  return {
    monthlyData,
    totalAmount,
    totalTransactions,
    monthsWithActivity,
  };
}; 