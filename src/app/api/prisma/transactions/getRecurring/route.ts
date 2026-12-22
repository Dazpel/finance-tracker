import { getRecurringTransactions } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { isUuid } from "@lib/validation/uuidSchemas";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function GET(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url)
  const id = searchParams.get('reportId')

  if (!isUuid(id)) {
    return Response.json(
      { success: false, error: "Invalid reportId" },
      { status: 400 }
    );
  }

  const response = await getRecurringTransactions(prisma, user.id, id);

  if (!response.success) {
    return Response.json(
      { success: false, error: "Failed to load transactions" },
      { status: 500 }
    );
  }

  return Response.json({ success: true, response });
}
