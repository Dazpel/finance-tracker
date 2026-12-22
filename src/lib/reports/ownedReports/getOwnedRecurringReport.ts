import prisma from '@lib/prisma/prismaClient';
import { isUuid } from '@lib/validation/uuidSchemas';
import { RECURRING_REPORT_SUMMARY_SELECT } from './constants';
import type { OwnedResult, RecurringReportSummary } from './types';

// `reportId` is an untrusted URL value. The row is matched on id AND userId.
export const getOwnedRecurringReport = async (
  reportId: unknown,
  userId: string
): Promise<OwnedResult<RecurringReportSummary>> => {
  if (!isUuid(reportId)) return { success: true, data: null };

  try {
    const report = await prisma.recurringReport.findFirst({
      where: { id: reportId, userId },
      select: RECURRING_REPORT_SUMMARY_SELECT,
    });

    return {
      success: true,
      data: report && { ...report, createdAt: report.createdAt.toISOString() },
    };
  } catch (error) {
    console.error('[getOwnedRecurringReport]', error);
    return { success: false };
  }
};
