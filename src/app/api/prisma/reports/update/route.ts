import { updateReport } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { checkThresholdsAndNotify } from "@lib/notifications/thresholdCheck";
import { UpdateReportBodySchema } from "@lib/validation/reportSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function POST(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  // `reportData` is still accepted for older clients but ignored: totals are
  // recomputed server-side from the persisted rows.
  const parsed = UpdateReportBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, error: "Invalid report data" }, { status: 400 });
  }
  const { transactions, reportName, reportId, loaded } = parsed.data;

  const response = await updateReport(
    prisma,
    transactions,
    reportId,
    reportName,
    user.email,
    loaded ?? null
  );

  if (!response.success) {
    // `error` is a fixed, client-safe message (see PrismaResponse).
    return Response.json(
      { success: false, error: response.error ?? "Failed to update report", code: response.code },
      { status: response.status ?? 500 }
    );
  }

  // Bulk-edit of a draft/pending monthly report changes per-category totals
  // on the current-month Report row. Fire the threshold check so a
  // newly-crossed level alerts immediately instead of waiting for the
  // next Plaid sync. checkThresholdsAndNotify is a no-op when no
  // current-month auto-maintained report exists, so it's safe to call
  // unconditionally (covers edits to past/approved reports too).
  try {
    await checkThresholdsAndNotify(user.id);
  } catch (err) {
    console.error("[reports/update] threshold check failed:", err);
  }

  return Response.json({ success: true });
}
