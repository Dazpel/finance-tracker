import prisma from "@lib/prisma/prismaClient";
import { ReportStatus, ReportType } from "@generated/prisma/browser";
import { hasLostAllRows, isSameTotals } from "./compareTotals";
import { TOTALS_CHANGED } from "./constants";
import {
  computeReportTotals,
  isMonthFullyPast,
  monthDateRange,
  resolveAmount,
  resolveCategory,
  type Totals,
} from "./draftReport";
import { lockReport } from "./lockReport";
import { REPORT_TOTALS_SELECT } from "./ownedReports/constants";
import { isTransfer } from "./transfers/isTransfer";

export type ApproveReportResult =
  | {
      ok: true;
      report: { id: string; status: "APPROVED"; approvedAt: Date };
      transactionsAdded: number;
    }
  | {
      ok: false;
      message: string;
      httpStatus: number;
      code?: string;
    };

const ALREADY_APPROVED: ApproveReportResult = {
  ok: false,
  message: "Report is already APPROVED",
  httpStatus: 409,
};

// `displayedTotals`: what the client showed to the user, if it sent it. Only
// compared, never stored.
export async function approveReport(params: {
  userId: string;
  reportId: string;
  displayedTotals?: Partial<Totals>;
}): Promise<ApproveReportResult> {
  const { userId, reportId, displayedTotals = {} } = params;

  const report = await prisma.report.findUnique({
    where: { id: reportId },
  });
  if (!report) {
    return { ok: false, message: "Not found", httpStatus: 404 };
  }
  if (report.userId !== userId) {
    return { ok: false, message: "Forbidden", httpStatus: 403 };
  }
  if (report.reportType !== ReportType.MONTHLY) {
    return {
      ok: false,
      message: "Only monthly reports can be approved",
      httpStatus: 400,
    };
  }
  if (report.status === ReportStatus.APPROVED) return ALREADY_APPROVED;
  if (report.status === ReportStatus.DRAFT) {
    return {
      ok: false,
      message:
        "Cannot approve a report still in the 7-day grace window. Wait for status to become PENDING_APPROVAL.",
      httpStatus: 409,
    };
  }
  if (report.status !== ReportStatus.PENDING_APPROVAL) {
    return {
      ok: false,
      message: `Report is already ${report.status}`,
      httpStatus: 409,
    };
  }
  if (report.month == null || report.year == null) {
    return {
      ok: false,
      message: "Report missing month/year",
      httpStatus: 500,
    };
  }

  const target = { month: report.month, year: report.year };
  if (!isMonthFullyPast(target, new Date())) {
    return {
      ok: false,
      message: "Cannot approve a report for the current or future month",
      httpStatus: 400,
    };
  }

  // Returning (not throwing) commits: a mismatch must keep the fresh totals.
  return prisma.$transaction(
    async (tx): Promise<ApproveReportResult> => {
      const locked = await lockReport(tx, {
        id: reportId,
        userId,
        statuses: [ReportStatus.PENDING_APPROVAL],
      });
      if (!locked) return ALREADY_APPROVED;

      const stored = await tx.report.findUniqueOrThrow({
        where: { id: reportId, userId },
        select: REPORT_TOTALS_SELECT,
      });
      const rows = await tx.syncedTransaction.findMany({
        where: { userId, date: monthDateRange(target) },
      });

      if (hasLostAllRows(stored, rows.length)) {
        return {
          ok: false,
          message:
            "This report cannot be approved because none of its transactions are left, usually after a bank connection was removed. Its totals were kept.",
          httpStatus: 409,
        };
      }

      const totals = computeReportTotals(rows);
      if (!isSameTotals(totals, stored) || !isSameTotals(displayedTotals, totals)) {
        await tx.report.updateMany({
          where: { id: reportId, userId, status: ReportStatus.PENDING_APPROVAL },
          data: totals,
        });
        return {
          ok: false,
          message: "The totals of this report changed. Review the new totals and approve again.",
          httpStatus: 409,
          code: TOTALS_CHANGED,
        };
      }

      const approvedAt = new Date();
      await tx.report.updateMany({
        where: { id: reportId, userId, status: ReportStatus.PENDING_APPROVAL },
        data: { status: ReportStatus.APPROVED, approvedAt, ...totals },
      });

      // Frozen Transaction rows only keep the resolved label, not the Plaid path,
      // so a later recompute (edit/merge) could not tell a transfer apart. Leave
      // own-account transfers and card payments out of the snapshot so frozen
      // totals stay equal to what computeReportTotals produced here.
      const snapshotRows = rows.filter((t) => !t.userSoftDeleted && !isTransfer(t));
      await tx.transaction.createMany({
        data: snapshotRows.map((t) => ({
          reportId,
          userId,
          account_id: t.account_id,
          transaction_id: t.transaction_id,
          name: t.name?.trim() ? t.name : (t.merchant_name ?? ""),
          amount: resolveAmount(t),
          date: t.date,
          category: [resolveCategory(t)],
          notes: t.notes,
        })),
      });

      return {
        ok: true,
        report: { id: reportId, status: "APPROVED", approvedAt },
        transactionsAdded: snapshotRows.length,
      };
    },
    { timeout: 30000 }
  );
}
