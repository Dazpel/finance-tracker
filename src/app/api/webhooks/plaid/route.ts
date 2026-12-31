import { revalidateTag } from "next/cache";
import { after, NextResponse } from "next/server";
import prisma from "@lib/prisma/prismaClient";
import { accountsCacheTag } from "@lib/plaid/accountsCacheTag";
import { verifyPlaidWebhook } from "@lib/plaid/verifyWebhook";
import { syncTransactionsForAccount } from "@lib/plaid/syncTransactions";
import { checkThresholdsAndNotify } from "@lib/notifications/thresholdCheck";
import { toLoggableError } from "utils/errorLogging";

// The sync runs before the reply, and a first sync can outlast the 20s project default.
export const maxDuration = 60;

type WebhookBody = {
  webhook_type?: string;
  webhook_code?: string;
  item_id?: string;
};

const SYNC_CODES = new Set([
  "SYNC_UPDATES_AVAILABLE",
  "INITIAL_UPDATE",
  "HISTORICAL_UPDATE",
  "DEFAULT_UPDATE",
]);

export async function POST(request: Request) {
  const rawBody = await request.text();

  // Plaid resends on 5xx but not on 401, so a failed key lookup must not look like a bad signature.
  const verification = await verifyPlaidWebhook(rawBody, request.headers);
  if (verification === "unavailable") {
    return NextResponse.json({ error: "Verification unavailable" }, { status: 503 });
  }
  if (verification === "invalid") {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { webhook_type, webhook_code, item_id } = body;

  if (webhook_type === "TRANSACTIONS" && webhook_code && SYNC_CODES.has(webhook_code)) {
    if (!item_id) {
      console.warn("Plaid webhook missing item_id", body);
      return NextResponse.json({ received: true });
    }

    const account = await prisma.plaidAccount.findUnique({
      where: { itemId: item_id },
      select: { id: true, userId: true },
    });

    if (!account) {
      console.warn(`Plaid webhook for unknown item_id: ${item_id}`);
      return NextResponse.json({ received: true });
    }

    const { id: accountId, userId } = account;
    // Sync before answering: a 5xx makes Plaid resend the webhook.
    try {
      const result = await syncTransactionsForAccount(accountId);
      if (result.skipped) {
        console.log(
          `Plaid sync [${webhook_code}] account=${accountId} skipped (lock held)`
        );
        return NextResponse.json({ error: "Sync already running" }, { status: 503 });
      }
      console.log(
        `Plaid sync [${webhook_code}] account=${accountId} pages=${result.pages} +${result.added} ~${result.modified} -${result.removed}`
      );
    } catch (error) {
      console.error(
        "Plaid sync failed for account=%s code=%s:",
        accountId,
        webhook_code,
        toLoggableError(error)
      );
      return NextResponse.json({ error: "Sync failed" }, { status: 500 });
    }

    // Run AFTER the sync (which already called upsertCurrentMonthDraftReport).
    // Lives here, not inside draftReport.ts, so the notifications module
    // never enters draftReport's import graph — keeps the email SDK and
    // React Email components out of the client bundle (utils/functions.ts →
    // NextAuth options → prismaFunctions → draftReport is reachable from
    // client components).
    after(async () => {
      try {
        await checkThresholdsAndNotify(userId, new Date());
      } catch (err) {
        console.error(
          `[plaid-webhook] threshold check failed for user=${userId}:`,
          err
        );
      }
    });
  } else {
    console.log(`Plaid webhook [${webhook_type}/${webhook_code}] item=${item_id}`);

    // ITEM webhooks (ERROR, LOGIN_REPAIRED, ...) change the connection status that
    // getAccountsData caches, often from outside the user's current session.
    if (webhook_type === "ITEM" && item_id) {
      const account = await prisma.plaidAccount.findUnique({
        where: { itemId: item_id },
        select: { userId: true },
      });
      if (account) revalidateTag(accountsCacheTag(account.userId), { expire: 0 });
    }
  }

  return NextResponse.json({ received: true });
}
