import prisma from "@lib/prisma/prismaClient";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

export async function GET() {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const accountCount = await prisma.plaidAccount.count({
      where: { userId: user.id },
    });
    return Response.json({ success: true, isAccessTokenValid: accountCount > 0 });
  } catch (error) {
    console.error("[accessToken/checkValid]", error);
    return Response.json(
      { success: false, error: "Failed to check connections" },
      { status: 500 }
    );
  }
}
