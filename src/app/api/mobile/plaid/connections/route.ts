import { plaidClient } from "@lib/plaid";
import { decryptSecret } from "@lib/crypto/decryptSecret";
import prisma from "@lib/prisma/prismaClient";
import { requireMobileUser } from "@lib/auth/requireMobileUser";
import { toLoggableError } from "utils/errorLogging";

export async function GET(request: Request) {
  const auth = await requireMobileUser(request);
  if (!auth.ok) return auth.response;
  const { id: userId } = auth.user;

  try {
    const accounts = await prisma.plaidAccount.findMany({
      where: { userId },
      select: {
        id: true,
        institutionName: true,
        accessToken: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    });

    const connections = await Promise.all(
      accounts.map(async (account) => {
        try {
          await plaidClient.accountsGet({ access_token: decryptSecret(account.accessToken) });
          return {
            id: account.id,
            institutionName: account.institutionName,
            needsUpdate: false,
            createdAt: account.createdAt.toISOString(),
          };
        } catch (error: any) {
          // Not an answer from Plaid, e.g. a wrong PLAID_TOKEN_ENCRYPTION_KEY.
          if (!error?.response) console.error("[/api/mobile/plaid/connections GET]", toLoggableError(error));
          // Any accountsGet failure (not narrowed to ITEM_LOGIN_REQUIRED) is
          // treated as "needs update" — a broad signal is safer than missing
          // a re-auth-required state the UI should surface.
          return {
            id: account.id,
            institutionName: account.institutionName,
            needsUpdate: true,
            errorCode: error?.response?.data?.error_code ?? "UNKNOWN_ERROR",
            createdAt: account.createdAt.toISOString(),
          };
        }
      })
    );

    return Response.json({ success: true, response: { connections } });
  } catch (error) {
    console.error("[/api/mobile/plaid/connections GET]", toLoggableError(error));
    return Response.json(
      { success: false, error: "Failed to load connections" },
      { status: 500 }
    );
  }
}
