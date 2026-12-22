import prisma from '@lib/prisma/prismaClient';
import { ReportStatus, ReportType } from '@generated/prisma/browser';
import { hasLostAllRows, isSameTotals } from './compareTotals';
import { computeReportTotals, monthDateRange } from './draftReport';
import { lockReport } from './lockReport';
import { REPORT_TOTALS_SELECT } from './ownedReports/constants';

// Keeps the totals of the user's PENDING_APPROVAL months equal to their live rows,
// so nobody is asked to approve outdated numbers. Never writes `status`.
//
// `autoMaintainedAt` marks the reports built from synced rows. Reports the user
// created or merged have it null (and are always APPROVED), so they never match.
export async function recomputePendingReportsForUser(userId: string): Promise<void> {
  const pending = await prisma.report.findMany({
    where: {
      userId,
      reportType: ReportType.MONTHLY,
      status: ReportStatus.PENDING_APPROVAL,
      autoMaintainedAt: { not: null },
      month: { not: null },
      year: { not: null },
    },
    select: { id: true, month: true, year: true, ...REPORT_TOTALS_SELECT },
  });

  for (const { id, month, year, ...stored } of pending) {
    if (month == null || year == null) continue;
    // Removed rows included: hasLostAllRows needs them, computeReportTotals skips them.
    const rowsQuery = { where: { userId, date: monthDateRange({ month, year }) } };

    try {
      const rows = await prisma.syncedTransaction.findMany(rowsQuery);
      if (hasLostAllRows(stored, rows.length)) continue;
      if (isSameTotals(computeReportTotals(rows), stored)) continue;

      // Something changed. Read again under the lock, so a slower run cannot
      // overwrite the result of a newer edit.
      await prisma.$transaction(async (tx) => {
        const locked = await lockReport(tx, { id, userId, statuses: [ReportStatus.PENDING_APPROVAL] });
        if (!locked) return;

        const freshRows = await tx.syncedTransaction.findMany(rowsQuery);
        if (hasLostAllRows(stored, freshRows.length)) return;

        await tx.report.updateMany({
          where: { id, userId, status: ReportStatus.PENDING_APPROVAL },
          data: computeReportTotals(freshRows),
        });
      });
    } catch (error) {
      // One month must not stop the others or the current draft. approveReport
      // checks the totals again before locking anything.
      console.error(`[recomputePendingReports] failed for report=${id}:`, error);
    }
  }
}
