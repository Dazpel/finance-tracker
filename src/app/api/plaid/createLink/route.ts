import { plaidClient } from "@lib/plaid";
import { decryptSecret } from "@lib/crypto/decryptSecret";
import prisma from "@lib/prisma/prismaClient";
import { CountryCode, Products } from "plaid/legacy";
import { NextResponse } from "next/server";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { isUuid } from "@lib/validation/uuidSchemas";
import { toLoggableError } from "utils/errorLogging";

export async function POST(request: Request) {
  try {
    const user = await getAuthorizedSessionUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: "Invalid request" }, { status: 400 });
    }

    const updateMode = Boolean(body.updateMode);
    const plaidAccountId: unknown = body.plaidAccountId;

    let accessToken: string | undefined;

    if (updateMode) {
      if (!isUuid(plaidAccountId)) {
        return NextResponse.json(
          { success: false, error: "Invalid plaidAccountId" },
          { status: 400 }
        );
      }

      // The userId filter is mandatory — one user must never reconnect another user's item.
      const account = await prisma.plaidAccount.findFirst({
        where: { id: plaidAccountId, userId: user.id },
        select: { accessToken: true },
      });

      if (!account) {
        return NextResponse.json(
          { success: false, error: "Connection not found" },
          { status: 404 }
        );
      }

      accessToken = decryptSecret(account.accessToken);
    }

    const createTokenRequest = {
      user: { client_user_id: process.env.PLAID_CLIENT_ID as string },
      client_name: "Finance-tracker",
      language: "en",
      products: [Products.Transactions],
      country_codes: [CountryCode.Us],
      ...(process.env.PLAID_WEBHOOK_URL
        ? { webhook: process.env.PLAID_WEBHOOK_URL }
        : {}),
    }

    const requestVariables = updateMode
      ? { ...createTokenRequest, access_token: accessToken }
      : createTokenRequest;

    const tokenResponse = await plaidClient.linkTokenCreate(requestVariables);

    return NextResponse.json({
      link_token: tokenResponse.data.link_token,
      expires_at: tokenResponse.data.expiration
    });
  } catch (error) {
    console.error("Plaid link token creation error:", toLoggableError(error));
    return NextResponse.json(
      { success: false, error: "Failed to create connection link" },
      { status: 500 }
    );
  }
}
