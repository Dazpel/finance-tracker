import prisma from "@lib/prisma/prismaClient";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { sortTransactionsByDateDesc } from "utils/functions";
import { toLoggableError } from "utils/errorLogging";
import {
  fetchUserTransactions,
  refreshUserTransactions,
} from "utils/serverTransactions";

export async function GET(req: Request) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  if (!startDate || !endDate) {
    return Response.json({ success: false, error: "Missing date parameters" });
  }

  try {
    const accounts = await prisma.plaidAccount.findMany({
      where: { userId: user.id },
      select: { accessToken: true },
    });

    await refreshUserTransactions(accounts);
    const { success, transactions } = await fetchUserTransactions(
      startDate,
      endDate,
      accounts,
    );

    if (!success) {
      return Response.json(
        { success: false, error: "Failed to fetch transactions" },
        { status: 500 }
      );
    }

    const sortedTransactions = sortTransactionsByDateDesc(transactions);

    return Response.json({ success: true, transactions: sortedTransactions });
  } catch (error) {
    console.error("[plaid/getTransactions]", toLoggableError(error));
    return Response.json(
      { success: false, error: "Failed to fetch transactions" },
      { status: 500 }
    );
  }
}
