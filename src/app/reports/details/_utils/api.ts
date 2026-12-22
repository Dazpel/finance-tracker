import { ReportType } from "@generated/prisma/browser";
import type { Totals } from "@lib/reports/draftReport";
import { fetchJson } from "utils/fetchJson";
import { filterTransactions } from "utils/functions";
import { TransactionWithNotes } from "utils/types";

type ReportTransactionsResponse = {
  response: {
    data: {
      transactions?: TransactionWithNotes[];
      childReports?: { transactions: TransactionWithNotes[] }[];
    } | null;
  };
};

export type ApproveReportResult =
  | { ok: true; transactionsAdded: number }
  | { ok: false; status: number; error: string; code?: string };

// `displayedTotals`: what the dialog showed. The server refuses to lock anything else.
export async function approveReport(
  reportId: string | number,
  displayedTotals: Totals
): Promise<ApproveReportResult> {
  try {
    const res = await fetch(`/api/prisma/reports/${reportId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayedTotals }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      return {
        ok: false,
        status: res.status,
        error: json.error ?? "Failed to approve report",
        code: json.code,
      };
    }
    return { ok: true, transactionsAdded: json.transactionsAdded ?? 0 };
  } catch {
    return { ok: false, status: 0, error: "Failed to approve report" };
  }
}

// Throws on any failure, including a report that no longer exists.
export async function fetchReportTransactions(
  reportId: string,
  reportType: ReportType,
  signal: AbortSignal
): Promise<TransactionWithNotes[]> {
  const { response } = await fetchJson<ReportTransactionsResponse>(
    `/api/prisma/transactions/get?reportId=${reportId}&reportType=${reportType}`,
    { signal }
  );
  if (!response.data) throw new Error("Report not found");

  return reportType === ReportType.ANNUAL
    ? (filterTransactions(response.data.childReports ?? []) as TransactionWithNotes[])
    : response.data.transactions ?? [];
}
