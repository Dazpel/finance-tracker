import 'server-only';

import prisma from '@lib/prisma/prismaClient';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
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
    select: { reportName: true },
  });
  if (!report) return { status: 'not-found' };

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

  return { status: 'ok', reportName: report.reportName, transactions };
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
