import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getExpenseThresholds } from "@lib/notifications/getExpenseThresholds";

export async function GET() {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const thresholds = await getExpenseThresholds(user.id);

    return Response.json({ success: true, response: thresholds });
  } catch (error) {
    console.error("[/api/prisma/thresholds/get]", error);
    return Response.json(
      { success: false, error: "Failed to load thresholds" },
      { status: 500 }
    );
  }
}
