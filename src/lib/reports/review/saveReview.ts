import prisma from '@lib/prisma/prismaClient';
import { OPEN_REPORT_STATUSES } from '@lib/reports/constants';
import { monthDateRange, resolveCategory } from '@lib/reports/draftReport';
import { lockReport } from '@lib/reports/lockReport';
import { findReviewReport } from './findReviewReport';
import { selectUnreviewed } from './selectUnreviewed';
import type { SaveReviewParams, SaveReviewResult } from './types';

// Saves one answer for the given rows only; the merchant's other rows stay as they are.
// Does not refresh the report totals: the caller does that when the category changed.
export async function saveReview(params: SaveReviewParams): Promise<SaveReviewResult> {
  const { userId, reportId, shownCategory, category } = params;
  const requestedIds = new Set(params.ids);

  const report = await findReviewReport(userId, reportId);
  if (!report.ok) return report;

  return prisma.$transaction(async (tx): Promise<SaveReviewResult> => {
    const locked = await lockReport(tx, { id: reportId, userId, statuses: OPEN_REPORT_STATUSES });
    if (!locked) return { ok: false, reason: 'APPROVED' };

    // Bank syncs, the AI categorizer and correction spreading can write rows without the
    // report lock. Lock the rows too, so what is read next cannot change before the save.
    await tx.syncedTransaction.updateMany({
      where: { id: { in: [...requestedIds] }, userId },
      data: { updatedAt: new Date() },
    });

    const monthRows = await tx.syncedTransaction.findMany({
      where: { userId, date: monthDateRange(report) },
    });
    const ids = selectUnreviewed(monthRows)
      .filter((row) => requestedIds.has(row.id) && resolveCategory(row) === shownCategory)
      .map((row) => row.id);
    if (ids.length === 0) return { ok: true, updated: 0, skipped: requestedIds.size };

    const { count } = await tx.syncedTransaction.updateMany({
      where: { id: { in: ids }, userId },
      data: { userCategoryOverride: category, categorySource: 'user' },
    });
    return { ok: true, updated: count, skipped: requestedIds.size - count };
  });
}
