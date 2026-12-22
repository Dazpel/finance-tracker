import { deleteRecurringReport } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { isUuid } from "@lib/validation/uuidSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function POST(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const res = await request.json();
  const id = res.reportId;

  if (!id) {
    return Response.json({
      success: false,
      error: "Missing reportId",
    }, { status: 400 });
  }

  if (!isUuid(id)) {
    return Response.json(
      { success: false, error: "Invalid reportId" },
      { status: 400 }
    );
  }

  const response = await deleteRecurringReport(prisma, id, user.email);

  if (!response.success) {
    return Response.json(
      { success: false, error: response.error },
      { status: response.status ?? 500 }
    );
  }

  return Response.json({ success: true });
}
