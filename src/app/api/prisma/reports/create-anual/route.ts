import { createAnnualReport } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { isUuid } from "@lib/validation/uuidSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function POST(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const res = await request.json();
  const reportIds = res.reportIds;
  const reportName = res.reportName;
  // `res.reports` (client-computed totals) is ignored for older clients:
  // annual totals are summed from the user's own monthly Report rows.

  if (!reportIds || !reportName) {
    return Response.json({
      success: false,
      error: "Missing reportIds or reportName",
    });
  }

  if (!Array.isArray(reportIds) || !reportIds.every(isUuid)) {
    return Response.json(
      { success: false, error: "Invalid reportIds" },
      { status: 400 }
    );
  }

  const response = await createAnnualReport(prisma, reportIds, reportName, user.email);

  if (!response.success) {
    return Response.json(
      { success: false, error: response.error ?? "Failed to create anual report" },
      { status: response.status ?? 500 }
    );
  }

  return Response.json({ success: true });
}
