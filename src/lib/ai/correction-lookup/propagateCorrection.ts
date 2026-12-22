import prisma from "@lib/prisma/prismaClient";
import { type Prisma, ReportType } from "@generated/prisma/client";
import { OPEN_REPORT_STATUSES } from "@lib/reports/constants";
import { monthDateRange } from "@lib/reports/draftReport";
import { selectPropagationTargets } from "./selectPropagationTargets";
import type { UserCorrection } from "./types";

// Rows whose category the user did not choose themselves. `categorySource:
// { not: 'user' }` alone would drop NULL rows in SQL, hence the OR.
const NOT_USER_SOURCE = {
  OR: [{ categorySource: null }, { categorySource: { not: "user" as const } }],
};

// After a user correction, applies the same category to that user's other
// rows from the same merchant + flow in the same still-open month (DRAFT or
// PENDING_APPROVAL report). Rows the user categorized by hand are never
// touched; propagated rows are tagged 'lookup' (derived, not ground truth).
// Returns the number of rows updated. Callers must re-draft / recompute the
// report afterwards, exactly as they already do after the correction itself.
// Pass `client` to run inside the caller's transaction.
export async function propagateCorrections(
  userId: string,
  corrections: UserCorrection[],
  client: Prisma.TransactionClient = prisma
): Promise<number> {
  const byMonth = new Map<string, UserCorrection[]>();
  for (const c of corrections) {
    const monthKey = c.date.slice(0, 7);
    byMonth.set(monthKey, [...(byMonth.get(monthKey) ?? []), c]);
  }

  let updated = 0;
  for (const [monthKey, monthCorrections] of byMonth) {
    const [year, month] = monthKey.split("-").map(Number);
    if (!year || !month) continue;

    const openReport = await client.report.findFirst({
      where: {
        userId,
        year,
        month,
        reportType: ReportType.MONTHLY,
        autoMaintainedAt: { not: null },
        status: { in: OPEN_REPORT_STATUSES },
      },
      select: { id: true },
    });
    if (!openReport) continue;

    const candidates = await client.syncedTransaction.findMany({
      where: {
        userId,
        userSoftDeleted: false,
        date: monthDateRange({ month, year }),
        id: { notIn: monthCorrections.map((c) => c.id) },
        ...NOT_USER_SOURCE,
      },
      select: {
        id: true,
        merchant_name: true,
        name: true,
        amount: true,
        userCategoryOverride: true,
      },
    });

    const targets = selectPropagationTargets(
      monthCorrections,
      candidates.map((r) => ({
        id: r.id,
        merchantName: r.merchant_name,
        name: r.name,
        amount: r.amount,
        userCategoryOverride: r.userCategoryOverride,
      }))
    );

    for (const [category, ids] of targets) {
      const { count } = await client.syncedTransaction.updateMany({
        where: { id: { in: ids }, userId, ...NOT_USER_SOURCE },
        data: { userCategoryOverride: category, categorySource: "lookup" },
      });
      updated += count;
    }
  }

  return updated;
}
