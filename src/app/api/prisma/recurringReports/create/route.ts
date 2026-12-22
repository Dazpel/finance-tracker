import { createRecurringReport } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { CreateRecurringReportBodySchema } from "@lib/validation/reportSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function POST(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const parsed = CreateRecurringReportBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ success: false, error: "Invalid report data" }, { status: 400 });
  }
  const { reportData, reportName } = parsed.data;

  const response = await createRecurringReport(prisma, reportData, reportName, user.email);

  if (!response.success) {
    return Response.json(
      { success: false, error: "Failed to create report" },
      { status: response.status ?? 500 }
    );
  }

  return Response.json({ success: true });
}
