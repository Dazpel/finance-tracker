import { createReport } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { CreateReportBodySchema } from "@lib/validation/reportSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function POST(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  // `reportData` is still accepted for older clients but ignored: totals are
  // recomputed server-side from the transactions.
  const parsed = CreateReportBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, error: "Invalid report data" }, { status: 400 });
  }
  const { transactions, reportName } = parsed.data;

  const response = await createReport(prisma, transactions, reportName, user.email);

  if (!response.success) {
    return Response.json(
      { success: false, error: "Failed to create report" },
      { status: response.status ?? 500 }
    );
  }

  return Response.json({ success: true });
}
