import type { ExpenseKey } from "@lib/notifications/expenseKeys";

export type ThresholdValues = Record<ExpenseKey, number>;

export interface ThresholdsTableProps {
  initialThresholds: ThresholdValues;
}
