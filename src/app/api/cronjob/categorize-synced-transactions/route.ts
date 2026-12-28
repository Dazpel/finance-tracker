import { NextResponse } from "next/server";
import prisma from "@lib/prisma/prismaClient";
import {
  categorizeForUser,
  emptySourceCounts,
  MIN_TRANSACTION_DATE,
} from "@lib/ai/categorizeForUser";
import { upsertCurrentMonthDraftReport } from "@lib/reports/draftReport";
import { checkThresholdsAndNotify } from "@lib/notifications/thresholdCheck";

export const maxDuration = 60;

const MAX_ROWS_PER_RUN = 200;

export async function POST(request: Request) {
  const initTimer = Date.now();
  try {
    if (!process.env.CRON_SECRET) {
      console.error("CRON_SECRET is not configured");
      return NextResponse.json(
        { message: "Server misconfiguration" },
        { status: 500 }
      );
    }
    if (
      request.headers.get("Authorization") !==
      `Bearer ${process.env.CRON_SECRET}`
    ) {
      return NextResponse.json(
        { message: "Invalid authorization header" },
        { status: 401 }
      );
    }

    console.log("-----------------------------------");
    console.log("------- AI categorize synced transactions -------");
    console.log("-----------------------------------");

    // Bounded "first-come" head read: pull the oldest MAX_ROWS_PER_RUN
    // pending rows, then derive distinct userIds. This caps cron query
    // cost regardless of total pending-pool size, and matches the
    // first-come MAX_ROWS_PER_RUN semantics enforced by the loop below.
    const pendingHead = await prisma.syncedTransaction.findMany({
      where: {
        userCategoryOverride: null,
        userSoftDeleted: false,
        date: { gte: MIN_TRANSACTION_DATE },
      },
      orderBy: { createdAt: "asc" },
      take: MAX_ROWS_PER_RUN,
      select: { userId: true },
    });
    const userIds = [...new Set(pendingHead.map((r) => r.userId))];

    if (userIds.length === 0) {
      console.log("No transactions need categorization.");
      return NextResponse.json({ processed: 0 }, { status: 200 });
    }

    let totalUpdated = 0;
    let totalFailed = 0;
    let usersTouched = 0;
    const bySource = emptySourceCounts();

    for (const userId of userIds) {
      const remaining = MAX_ROWS_PER_RUN - totalUpdated - totalFailed;
      if (remaining <= 0) break;

      const result = await categorizeForUser(userId, { maxRows: remaining });
      totalUpdated += result.updated;
      totalFailed += result.failed;
      bySource.lookup += result.bySource.lookup;
      bySource.signal += result.bySource.signal;
      bySource.ai += result.bySource.ai;
      bySource.fallback += result.bySource.fallback;

      if (result.updated > 0) {
        usersTouched++;
        try {
          const now = new Date();
          await upsertCurrentMonthDraftReport(userId, now);
          await checkThresholdsAndNotify(userId, now);
        } catch (err) {
          console.error(
            `[categorize-cron] post-categorize work failed for user=${userId}:`,
            err
          );
        }
      }
    }

    console.log(
      `Categorized ${totalUpdated} rows across ${usersTouched} users (failed: ${totalFailed}). ` +
        `bySource lookup=${bySource.lookup} signal=${bySource.signal} ai=${bySource.ai} fallback=${bySource.fallback}`
    );

    // Rows failed and the model resolved none: it is down or retired. Lookup and signal
    // rows still go through then, so `processed` alone would hide it. A non-200 turns the
    // GitHub run red. Its curl first retries a 500 twice; saved rows are not redone.
    const modelIsFailing = totalFailed > 0 && bySource.ai + bySource.fallback === 0;

    return NextResponse.json(
      { processed: totalUpdated, failed: totalFailed, users: usersTouched, bySource },
      { status: modelIsFailing ? 500 : 200 }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  } finally {
    console.log(`Time taken: ${Date.now() - initTimer}ms`);
  }
}
