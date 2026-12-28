import prisma from "@lib/prisma/prismaClient";
import { plaidClient } from "@lib/plaid";
import { decryptSecret } from "@lib/crypto/decryptSecret";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { TransactionStream } from "plaid/legacy";
import { formatPlaidTransactions } from "utils/functions";
import { toLoggableError } from "utils/errorLogging";
import { refreshUserTransactions } from "utils/serverTransactions";

export const maxDuration = 20;

export async function GET() {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const inflows: TransactionStream[] = [];
  const outflows: TransactionStream[] = [];

  try {
    const accounts = await prisma.plaidAccount.findMany({
      where: { userId: user.id },
      select: { accessToken: true },
    });

    await refreshUserTransactions(accounts);
    await Promise.all(
      accounts.map(async (account) => {
        const response = await plaidClient.transactionsRecurringGet({
          access_token: decryptSecret(account.accessToken),
        });

        inflows.push(...response.data.inflow_streams);
        outflows.push(...response.data.outflow_streams);
      })
    );

    const formattedOutflows = formatPlaidTransactions(outflows, true);
    const formattedInflows = formatPlaidTransactions(inflows, true);

    return Response.json({ success: true, outflows: formattedOutflows, inflows: formattedInflows });
  } catch (error) {
    // Never return or log the raw axios error: its config carries PLAID-SECRET
    // and the access_token.
    console.error("[plaid/getRecurringTransactions]", toLoggableError(error));
    return Response.json(
      { success: false, error: "Failed to fetch recurring transactions" },
      { status: 500 }
    );
  }
}
