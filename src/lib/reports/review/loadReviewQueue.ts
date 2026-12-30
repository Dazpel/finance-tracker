import prisma from '@lib/prisma/prismaClient';
import { monthDateRange } from '@lib/reports/draftReport';
import { monthKeyOfReport } from '@lib/spending/months';
import { findReviewReport } from './findReviewReport';
import { groupUnreviewed } from './groupUnreviewed';
import { selectUnreviewed } from './selectUnreviewed';
import type { ReviewQueueResult } from './types';

export async function loadReviewQueue(userId: string, reportId: string): Promise<ReviewQueueResult> {
  const report = await findReviewReport(userId, reportId);
  if (!report.ok) return report;

  const monthRows = await prisma.syncedTransaction.findMany({
    where: { userId, date: monthDateRange(report) },
  });
  const unreviewed = selectUnreviewed(monthRows);

  return {
    ok: true,
    monthKey: monthKeyOfReport(report),
    unreviewedCount: unreviewed.length,
    groups: groupUnreviewed(unreviewed),
  };
}
