import { ReportStatus, ReportType, type Prisma } from '@generated/prisma/client';
import type { ReportTransactionInput } from '@lib/validation/reportSchemas';
import { formatTransactions } from 'utils/functions';
import { recomputeFrozenReportTotals } from './recomputeFrozenReportTotals';

// Saves the edit page of an approved month by replacing its frozen rows. Runs
// inside the caller's transaction. Returns false, with nothing written, when the
// report changed since the page loaded it.
//
// The guarded update both checks the version and takes the report row lock, so it
// must stay the first statement. Every write to the frozen rows moves updatedAt
// (through recomputeFrozenReportTotals). Prisma writes it with milliseconds into a
// TIMESTAMP(3) column, so the ISO string the page got back matches exactly.
export const saveApprovedReport = async (
  tx: Prisma.TransactionClient,
  params: {
    reportId: string;
    userId: string;
    reportName: string;
    transactions: ReportTransactionInput[];
    loadedUpdatedAt: string;
  }
): Promise<boolean> => {
  const { reportId, userId, reportName, transactions, loadedUpdatedAt } = params;

  const { count } = await tx.report.updateMany({
    where: {
      id: reportId,
      userId,
      status: ReportStatus.APPROVED,
      reportType: ReportType.MONTHLY,
      updatedAt: new Date(loadedUpdatedAt),
    },
    data: { reportName },
  });
  if (count !== 1) return false;

  // Totals a client might send are ignored: they are recomputed from the new rows.
  await tx.transaction.deleteMany({ where: { reportId, userId } });
  await tx.transaction.createMany({
    data: formatTransactions(transactions, userId).map((row) => ({ ...row, reportId })),
  });
  await recomputeFrozenReportTotals(reportId, tx);
  return true;
};
