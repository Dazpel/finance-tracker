import 'server-only';

import prisma from '@lib/prisma/prismaClient';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import { OPEN_REPORT_STATUSES } from '@lib/reports/constants';
import { monthDateRange } from '@lib/reports/draftReport';
import { toReportTransaction } from '@lib/reports/toReportTransaction';
import { isTransfer } from '@lib/reports/transfers/isTransfer';
import { isUuid } from '@lib/validation/uuidSchemas';
import { ReportType } from '@generated/prisma/browser';
import { ReportTypeSchema } from './schemas';
import type { InsightsData, InsightsSearchParams, ReportInsights } from './types';

// Deliberately not server actions: only the page calls these, so they must not
// become public endpoints.

async function getEarliestTransactionYear(userId: string): Promise<number> {
  const earliest = await prisma.transaction.findFirst({
    where: { userId },
    orderBy: { date: 'asc' },
    select: { date: true },
  });

  // Dates are 'YYYY-MM-DD' strings; slice instead of parsing so the server
  // timezone can never shift Jan 1 into the previous year.
  // Imported or cleared dates can be anything ('01/05/24', ''): the date picker
  // throws on an invalid year.
  const year = earliest?.date.match(/^\d{4}(?=-)/)?.[0];
  return year ? Number(year) : new Date().getFullYear();
}

async function getReportInsights(
  userId: string,
  { reportId, reportType }: InsightsSearchParams
): Promise<ReportInsights> {
  const type = ReportTypeSchema.safeParse(reportType);
  if (!isUuid(reportId) || !type.success) return { status: 'not-found' };

  const report = await prisma.report.findFirst({
    where: { id: reportId, userId, reportType: type.data },
    select: { reportName: true, status: true, month: true, year: true },
  });
  if (!report) return { status: 'not-found' };

  // An open month has no frozen rows yet. Use its live ones, counting the same rows
  // as its totals do (computeReportTotals).
  const { reportName, status, month, year } = report;
  if (OPEN_REPORT_STATUSES.includes(status) && month != null && year != null) {
    const rows = await prisma.syncedTransaction.findMany({
      where: { userId, userSoftDeleted: false, date: monthDateRange({ month, year }) },
      orderBy: { date: 'desc' },
    });
    const counted = rows.filter((row) => !isTransfer(row));
    return {
      status: 'ok',
      reportName,
      transactions: counted.map((row) => toReportTransaction(row, reportId)),
    };
  }

  // An annual report owns no transactions itself; they belong to its monthly reports.
  const transactions = await prisma.transaction.findMany({
    where: {
      userId,
      ...(type.data === ReportType.ANNUAL
        ? { report: { parentReportId: reportId, userId } }
        : { reportId }),
    },
    orderBy: { date: 'desc' },
  });

  return { status: 'ok', reportName, transactions };
}

export async function getInsightsData(params: InsightsSearchParams): Promise<InsightsData> {
  try {
    const user = await getAuthorizedSessionUser();
    if (!user) return { status: 'unauthorized' };

    const [earliestYear, report] = await Promise.all([
      getEarliestTransactionYear(user.id),
      params.reportId === undefined ? undefined : getReportInsights(user.id, params),
    ]);

    return { status: 'ok', earliestYear, report };
  } catch (error) {
    console.error('Error loading insights:', error);
    return { status: 'error' };
  }
}
