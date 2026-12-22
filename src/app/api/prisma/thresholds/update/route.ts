import prisma from "@lib/prisma/prismaClient";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { thresholdUpdateSchema } from "@lib/notifications/thresholdUpdateSchema";

export async function PUT(request: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = thresholdUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { success: false, error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Empty body is a no-op success — guard against it to avoid an empty update.
  if (Object.keys(parsed.data).length === 0) {
    return Response.json({ success: false, error: "No fields to update" }, { status: 400 });
  }

  try {
    const updated = await prisma.expenseThreshold.upsert({
      where: { userId: user.id },
      update: parsed.data,
      create: { userId: user.id, ...parsed.data },
    });

    return Response.json({ success: true, response: updated });
  } catch (error) {
    console.error("[/api/prisma/thresholds/update]", error);
    return Response.json(
      { success: false, error: "Failed to update thresholds" },
      { status: 500 }
    );
  }
}
