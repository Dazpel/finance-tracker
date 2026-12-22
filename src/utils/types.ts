import { ReportType, ReportStatus } from "@generated/prisma/browser";
import { TransactionBase } from "plaid/legacy";

// Extended transaction type that includes notes field
export type TransactionWithNotes = TransactionBase & {
  notes?: string;
};

export type CategoryValues = {
  "food & drink": number;
  "bills & utilities": number;
  car: number;
  entertainment: number;
  groceries: number;
  "health & wellness": number;
  personal: number;
  shopping: number;
  "fees & adjustments": number;
  others: number;
  revenue: number;
  charity: number;
};

export type RecurringReportDataDTO = {
  id: string
  inflow: number;
  outflow: number;
  total: number;
  reportName: string;
};

export type ReportDataDTO = {
  id: string;
  reportType: ReportType;
  reportName: string;
  createdAt: string;
  status?: ReportStatus;
  month?: number | null;
  year?: number | null;
  autoMaintainedAt?: string | null;
  approvedAt?: string | null;
  foodAndDrink: number;
  billsAndUtilities: number;
  car: number;
  entertainment: number;
  groceries: number;
  healthAndWellness: number;
  personal: number;
  shopping: number;
  feesAndAdjustments: number;
  others: number;
  revenue: number;
  charity: number;
  expenses: number;
  total: number;
}

export enum defaultColorVariants {
  default = "default",
  primary = "primary",
  secondary = "secondary",
  success = "success",
  warning = "warning",
  danger = "danger",
}
