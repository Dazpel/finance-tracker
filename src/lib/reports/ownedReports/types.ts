import type { ReportStatus, ReportType } from '@generated/prisma/browser';
import type { Totals } from '@lib/reports/draftReport';

// `data: null` covers every "no such report for you" case (missing, malformed
// or someone else's id), so callers cannot tell them apart. `success: false`
// means the lookup itself failed.
export type OwnedResult<T> = { success: true; data: T | null } | { success: false };

// Only what the report pages render. Safe to pass to client components.
export type ReportSummary = {
  id: string;
  reportName: string;
  reportType: ReportType;
  status: ReportStatus;
  month: number | null;
  year: number | null;
  createdAt: string;
  updatedAt: string;
  totals: Totals;
};

export type RecurringReportSummary = {
  id: string;
  reportName: string;
  inflow: number;
  outflow: number;
  createdAt: string;
};
