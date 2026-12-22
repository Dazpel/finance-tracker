import { formatSpending, isNetRefund } from "utils/formatSpending";

const formatNumber = (value: number): string =>
  value % 1 !== 0 ? value.toFixed(2) : String(value);

// Category columns hold spending as a positive number and `expenses` as a
// negative one, so a net refund is a negative category or positive expenses.
export const isNetRefundValue = (key: string, value: number): boolean => {
  if (key === "revenue" || key === "total") return false;
  return isNetRefund(key === "expenses" ? -value : value);
};

export const formatReportValue = (key: string, value: number): string => {
  if (isNetRefundValue(key, value)) {
    return formatSpending(-Math.abs(value), (magnitude) => formatNumber(Number(magnitude.toFixed(2))));
  }
  if (key === "expenses" || key === "total") return formatNumber(value);
  return formatNumber(Number(Math.abs(value).toFixed(2)));
};
