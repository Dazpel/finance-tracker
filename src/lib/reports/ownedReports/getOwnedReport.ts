import prisma from '@lib/prisma/prismaClient';
import type { Totals } from '@lib/reports/draftReport';
import { isUuid } from '@lib/validation/uuidSchemas';
import { REPORT_SUMMARY_SELECT, REPORT_TOTAL_KEYS } from './constants';
import type { OwnedResult, ReportSummary } from './types';

// `reportId` is an untrusted URL value. The row is matched on id AND userId.
export const getOwnedReport = async (
  reportId: unknown,
  userId: string
): Promise<OwnedResult<ReportSummary>> => {
  if (!isUuid(reportId)) return { success: true, data: null };

  try {
    const report = await prisma.report.findFirst({
      where: { id: reportId, userId },
      select: REPORT_SUMMARY_SELECT,
    });
    if (!report) return { success: true, data: null };

    return {
      success: true,
      data: {
        id: report.id,
        reportName: report.reportName,
        reportType: report.reportType,
        status: report.status,
        month: report.month,
        year: report.year,
        createdAt: report.createdAt.toISOString(),
        updatedAt: report.updatedAt.toISOString(),
        totals: Object.fromEntries(REPORT_TOTAL_KEYS.map((key) => [key, report[key]])) as Totals,
      },
    };
  } catch (error) {
    console.error('[getOwnedReport]', error);
    return { success: false };
  }
};
