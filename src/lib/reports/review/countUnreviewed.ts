import { ReportType, type Report } from '@generated/prisma/browser';
import prisma from '@lib/prisma/prismaClient';
import { OPEN_REPORT_STATUSES } from '@lib/reports/constants';
import { monthDateRange } from '@lib/reports/draftReport';
import { selectUnreviewed } from './selectUnreviewed';

// `report` must already be verified as the caller's own. Reports without a review
// queue (approved, annual, hand-made) count 0 and read no rows.
export async function countUnreviewed(report: Report): Promise<number> {
  const { userId, reportType, status, autoMaintainedAt, month, year } = report;
  if (reportType !== ReportType.MONTHLY || !OPEN_REPORT_STATUSES.includes(status)) return 0;
  if (!autoMaintainedAt || month == null || year == null) return 0;

  const monthRows = await prisma.syncedTransaction.findMany({
    where: { userId, date: monthDateRange({ month, year }) },
  });
  return selectUnreviewed(monthRows).length;
}
