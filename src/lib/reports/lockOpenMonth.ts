import { ReportStatus, ReportType, type Prisma } from '@generated/prisma/browser';
import { OPEN_REPORT_STATUSES } from './constants';

// For an edit of one synced row: returns false when the row's month is already
// approved. Otherwise locks that month's report (see lockReport for the order), so
// it cannot be approved before the edit commits. A month without a report has
// nothing to lock and stays editable.
//
// Locking before looking for an approved report is what makes this safe: if an
// approval is in progress the update waits for it, then no longer matches.
export const lockOpenMonth = async (
  tx: Prisma.TransactionClient,
  userId: string,
  date: string
): Promise<boolean> => {
  const [year, month] = date.split('-').map(Number);
  const monthReport = {
    userId,
    year,
    month,
    reportType: ReportType.MONTHLY,
    autoMaintainedAt: { not: null },
  };

  const { count } = await tx.report.updateMany({
    where: { ...monthReport, status: { in: OPEN_REPORT_STATUSES } },
    data: { updatedAt: new Date() },
  });
  if (count > 0) return true;

  const approved = await tx.report.findFirst({
    where: { ...monthReport, status: ReportStatus.APPROVED },
    select: { id: true },
  });
  return !approved;
};
