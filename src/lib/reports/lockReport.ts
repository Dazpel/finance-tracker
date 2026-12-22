import type { Prisma, ReportStatus } from '@generated/prisma/browser';

// Takes the row lock on one report until the transaction ends, and only if it is
// still in one of `statuses`. Returns false otherwise.
//
// Lock order for the whole app: the Report row FIRST, then SyncedTransaction or
// Transaction rows. Every transaction that touches both must follow it, or two of
// them can deadlock. Read the rows after this call: at READ COMMITTED (the Postgres
// default) each later statement sees what was committed while waiting for the lock.
export const lockReport = async (
  tx: Prisma.TransactionClient,
  report: { id: string; userId: string; statuses: ReportStatus[] }
): Promise<boolean> => {
  const { count } = await tx.report.updateMany({
    where: { id: report.id, userId: report.userId, status: { in: report.statuses } },
    data: { updatedAt: new Date() },
  });
  return count === 1;
};
