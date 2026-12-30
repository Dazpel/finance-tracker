import { revalidateTag } from "next/cache";
import { plaidClient } from "@lib/plaid";
import { decryptSecret } from "@lib/crypto/decryptSecret";
import { accountsCacheTag } from "@lib/plaid/accountsCacheTag";
import { deleteUnreferencedDetails } from "@lib/plaid/details/cleanup";
import prisma from "@lib/prisma/prismaClient";
import { requireMobileUser } from "@lib/auth/requireMobileUser";
import { toLoggableError } from "utils/errorLogging";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireMobileUser(request);
  if (!auth.ok) return auth.response;
  const { id: userId } = auth.user;
  const { id: connectionId } = await params;

  try {
    const account = await prisma.plaidAccount.findFirst({
      where: { id: connectionId, userId },
      select: { accessToken: true },
    });

    if (!account) {
      return Response.json(
        { success: false, error: "Connection not found" },
        { status: 404 }
      );
    }

    const response = await plaidClient.itemRemove({
      access_token: decryptSecret(account.accessToken),
    });

    if (!response.data.request_id) {
      return Response.json(
        { success: false, error: "Connection not removed" },
        { status: 502 }
      );
    }

    // Deleting a PlaidAccount cascades automatically to SyncedTransaction,
    // PlaidCursor, and PlaidSyncLock via DB constraints — no manual cleanup.
    await prisma.plaidAccount.deleteMany({
      where: { id: connectionId, userId },
    });

    revalidateTag(accountsCacheTag(userId), { expire: 0 });

    await deleteUnreferencedDetails(userId).catch((error) =>
      console.error(
        "[/api/mobile/plaid/connections/[id] DELETE] details cleanup failed for user=%s connection=%s:",
        userId,
        connectionId,
        toLoggableError(error)
      )
    );

    return Response.json({ success: true, response: null });
  } catch (error) {
    console.error("[/api/mobile/plaid/connections/[id] DELETE]", toLoggableError(error));
    return Response.json(
      { success: false, error: "Failed to remove account" },
      { status: 500 }
    );
  }
}
