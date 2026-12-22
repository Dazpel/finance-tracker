import prisma from "@lib/prisma/prismaClient";
import { syncTransactionsForAccount } from "@lib/plaid/syncTransactions";
import { NextResponse } from "next/server";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { isUuid } from "@lib/validation/uuidSchemas";
import { toLoggableError } from "utils/errorLogging";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await getAuthorizedSessionUser();

    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const plaidAccountId: unknown = body?.plaidAccountId;

    if (!isUuid(plaidAccountId)) {
      return NextResponse.json(
        { success: false, error: "Invalid plaidAccountId" },
        { status: 400 }
      );
    }

    // The userId filter is mandatory — one user must never sync another user's item.
    const account = await prisma.plaidAccount.findFirst({
      where: { id: plaidAccountId, userId: user.id },
    });

    if (!account) {
      return NextResponse.json(
        { success: false, error: "Connection not found" },
        { status: 404 }
      );
    }

    const result = await syncTransactionsForAccount(account.id);

    return NextResponse.json({
      success: true,
      result: {
        added: result.added,
        modified: result.modified,
        removed: result.removed,
        pages: result.pages,
        skipped: result.skipped ?? false,
      },
    });
  } catch (error: unknown) {
    console.error("Plaid sync now error:", toLoggableError(error));
    const code = (error as { response?: { data?: { error_code?: string } } })
      ?.response?.data?.error_code;

    return NextResponse.json(
      { success: false, error: code ?? "Sync failed" },
      { status: 500 }
    );
  }
}
