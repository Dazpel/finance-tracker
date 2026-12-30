import prisma from '@lib/prisma/prismaClient';
import { requireMobileUser } from '@lib/auth/requireMobileUser';
import { getMerchantSummary } from './_utils/merchantSummary';
import { QuerySchema } from './_utils/schemas';
import { serializeDetails } from './_utils/serialize';

const findDetail = (userId: string, transactionId: string) =>
  prisma.plaidTransactionDetail.findFirst({
    where: { userId, transaction_id: transactionId },
    omit: { raw: true },
  });

const findDetailAndLiveRow = async (userId: string, transactionId: string) => {
  const detail = await findDetail(userId, transactionId);
  if (detail) {
    const liveRow = await prisma.syncedTransaction.findFirst({
      where: { userId, transaction_id: transactionId },
    });
    if (liveRow) return { detail, liveRow };
  }

  // A report row saved while pending keeps the pending id after the transaction posts, and
  // keeps the pending details stored. The posted ones are newer, so they come first.
  const postedRow = await prisma.syncedTransaction.findFirst({
    where: { userId, pending_transaction_id: transactionId },
  });
  const postedDetail = postedRow && (await findDetail(userId, postedRow.transaction_id));

  const bestDetail = postedDetail ?? detail;
  return bestDetail && { detail: bestDetail, liveRow: postedRow };
};

export async function GET(request: Request) {
  const auth = await requireMobileUser(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const parsed = QuerySchema.safeParse({ transactionId: searchParams.get('transactionId') });
  if (!parsed.success) {
    return Response.json({ success: false, error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const found = await findDetailAndLiveRow(auth.user.id, parsed.data.transactionId);
    if (!found) {
      return Response.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const { detail, liveRow } = found;
    const merchantSummary = await getMerchantSummary(auth.user.id, detail, liveRow);

    return Response.json({ success: true, response: serializeDetails(detail, liveRow, merchantSummary) });
  } catch (error) {
    console.error('[/api/mobile/transactions/details]', error);
    return Response.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
