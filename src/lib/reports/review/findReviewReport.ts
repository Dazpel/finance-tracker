import { ReportStatus, ReportType } from '@generated/prisma/browser';
import prisma from '@lib/prisma/prismaClient';
import type { ReviewReportResult } from './types';

// The month of a report whose categories can still be reviewed. Matched on id AND userId.
export async function findReviewReport(userId: string, reportId: string): Promise<ReviewReportResult> {
  const report = await prisma.report.findFirst({
    where: { id: reportId, userId, reportType: ReportType.MONTHLY, autoMaintainedAt: { not: null } },
    select: { status: true, month: true, year: true },
  });
  if (!report || report.month == null || report.year == null) return { ok: false, reason: 'NOT_FOUND' };
  if (report.status === ReportStatus.APPROVED) return { ok: false, reason: 'APPROVED' };

  return { ok: true, month: report.month, year: report.year };
}
