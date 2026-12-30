import { z } from 'zod';
import type { Prisma, SyncedTransaction } from '@generated/prisma/client';
import prisma from '@lib/prisma/prismaClient';
import { resolveAmount } from '@lib/reports/draftReport';
import { isTransfer } from '@lib/reports/transfers/isTransfer';
import { dedupePendingPosted } from '@api/mobile/transactions/synced/_utils/feed';
import { toCents } from 'utils/reportAmounts';
import type { DetailRow, MerchantSummary } from './types';

const sumAmounts = (rows: SyncedTransaction[]): number =>
  rows.reduce((sum, row) => sum + resolveAmount(row), 0);

// Pure. Money out only: refunds and income are left out.
export const summarizeMerchant = (rows: SyncedTransaction[], monthKey: string): MerchantSummary | null => {
  const payments = dedupePendingPosted(rows).filter((row) => resolveAmount(row) > 0);
  if (payments.length === 0) return null;

  return {
    count: payments.length,
    average: toCents(sumAmounts(payments) / payments.length),
    monthTotal: toCents(sumAmounts(payments.filter((row) => row.date.startsWith(monthKey)))),
    monthKey,
  };
};

// Prisma runs a case-insensitive `equals` as an ILIKE and does not escape the value.
const escapeLikePattern = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

// Rows without a stored detail have no entity id, so the name match keeps them in.
const findMerchantRows = async (userId: string, detail: DetailRow): Promise<SyncedTransaction[]> => {
  const sameMerchant: Prisma.SyncedTransactionWhereInput[] = [];

  if (detail.merchant_entity_id) {
    const details = await prisma.plaidTransactionDetail.findMany({
      where: { userId, merchant_entity_id: detail.merchant_entity_id },
      select: { transaction_id: true },
    });
    sameMerchant.push({ transaction_id: { in: details.map((row) => row.transaction_id) } });
  }
  if (detail.merchant_name) {
    sameMerchant.push({
      merchant_name: { equals: escapeLikePattern(detail.merchant_name), mode: 'insensitive' },
    });
  }

  return prisma.syncedTransaction.findMany({
    where: { userId, userSoftDeleted: false, OR: sameMerchant },
  });
};

// Without a live row the report row has the date the user sees. Hand-made rows can hold any text there.
const findReportDate = async (userId: string, transactionId: string): Promise<string | null> => {
  const reportRow = await prisma.transaction.findFirst({
    where: { userId, transaction_id: transactionId },
    select: { date: true },
  });
  return z.iso.date().safeParse(reportRow?.date).data ?? null;
};

export const getMerchantSummary = async (
  userId: string,
  detail: DetailRow,
  liveRow: SyncedTransaction | null
): Promise<MerchantSummary | null> => {
  if (!detail.merchant_entity_id && !detail.merchant_name) return null;
  if (liveRow && isTransfer(liveRow)) return null;

  const date = liveRow?.date ?? (await findReportDate(userId, detail.transaction_id)) ?? detail.authorized_date;
  const monthKey = date?.slice(0, 7);
  if (!monthKey) return null;

  return summarizeMerchant(await findMerchantRows(userId, detail), monthKey);
};
