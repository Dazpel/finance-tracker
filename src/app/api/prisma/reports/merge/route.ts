import { mergeReports } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { isUuid } from "@lib/validation/uuidSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function POST(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const res = await request.json();
  const reportId_1 = res.reportId_1;
  const reportId_2 = res.reportId_2;

  if (!reportId_1 || !reportId_2) {
    return Response.json({
      success: false,
      error: "Missing reportId_1 or reportId_2",
    });
  }

  if (!isUuid(reportId_1) || !isUuid(reportId_2)) {
    return Response.json(
      { success: false, error: "Invalid reportId" },
      { status: 400 }
    );
  }

  const response = await mergeReports(prisma, reportId_1, reportId_2, user.email);

  if (!response.success) {
    // `error` is a fixed, client-safe message (see PrismaResponse).
    return Response.json(
      { success: false, error: response.error ?? "Failed to merge reports" },
      { status: response.status ?? 500 }
    );
  }

  return Response.json({ success: true });
}
