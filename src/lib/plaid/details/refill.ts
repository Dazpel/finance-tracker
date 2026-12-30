import type { Transaction } from 'plaid/legacy';
import { z } from 'zod';
import { decryptSecret } from '@lib/crypto/decryptSecret';
import { fetchPlaidTransactions } from '@lib/plaid/duplicates/fetchPlaidTransactions';
import { getPaddedRange } from '@lib/plaid/duplicates/helpers';
import prisma from '@lib/prisma/prismaClient';
import { toLoggableError } from 'utils/errorLogging';
import { deleteUnreferencedDetails } from './cleanup';
import { countFilled } from './fillCounts';
import { mapTransactionDetail } from './mapTransactionDetail';
import type { RefillResult, TransactionDetailFields } from './types';

const WRITE_CHUNK_SIZE = 500;

type RefillAccount = { id: string; userId: string; accessToken: string };

// The transactions that have no detail row yet, and the dates they span.
const findCandidates = async ({ id, userId }: RefillAccount) => {
  const select = { transaction_id: true, date: true };
  const [syncedRows, reportRows, details] = await Promise.all([
    prisma.syncedTransaction.findMany({ where: { plaidAccountId: id, userId }, select }),
    prisma.transaction.findMany({ where: { userId }, select }),
    prisma.plaidTransactionDetail.findMany({ where: { userId }, select: { transaction_id: true } }),
  ]);

  const filledIds = new Set(details.map((row) => row.transaction_id));
  const synced = syncedRows.filter((row) => !filledIds.has(row.transaction_id));
  const syncedIds = new Set(synced.map((row) => row.transaction_id));
  const inReports = reportRows.filter(
    ({ transaction_id }) => !filledIds.has(transaction_id) && !syncedIds.has(transaction_id)
  );

  // Hand-added and CSV report rows can hold any text as their date, which Plaid would reject.
  const dates = [...synced, ...inReports]
    .map((row) => row.date)
    .filter((date) => z.iso.date().safeParse(date).success);

  return {
    syncedFilled: syncedRows.length - synced.length,
    knownIds: new Set([...syncedRows, ...reportRows].map((row) => row.transaction_id)),
    syncedIds,
    reportIds: new Set(inReports.map((row) => row.transaction_id)),
    range: dates.length ? getPaddedRange(dates, new Date()) : null,
  };
};

// Rows that got their details since the candidates were read are left alone.
const insertDetails = async (details: TransactionDetailFields[], userId: string): Promise<number> => {
  let written = 0;
  try {
    for (let i = 0; i < details.length; i += WRITE_CHUNK_SIZE) {
      const data = details.slice(i, i + WRITE_CHUNK_SIZE).map((detail) => ({ ...detail, userId }));
      const { count } = await prisma.plaidTransactionDetail.createMany({ data, skipDuplicates: true });
      written += count;
    }
  } finally {
    // A transaction can be deleted while Plaid answers, after which nothing would use its new
    // details. Also after a failed chunk, because the earlier chunks stay.
    await deleteUnreferencedDetails(userId).catch((error) =>
      console.error('[refillDetails] details cleanup failed for user=%s:', userId, toLoggableError(error))
    );
  }
  return written;
};

// Fills in the details of transactions saved before we stored them. Writes only
// PlaidTransactionDetail. The caller must have checked that the account belongs to the user.
export const refillDetailsForAccount = async (
  account: RefillAccount,
  { dryRun }: { dryRun: boolean }
): Promise<RefillResult> => {
  const { syncedFilled, knownIds, syncedIds, reportIds, range } = await findCandidates(account);

  let returned: Transaction[] = [];
  // The range ends today, so it is empty when every candidate has a later, hand-typed date.
  if (range && range.startDate <= range.endDate) {
    const { byId } = await fetchPlaidTransactions(decryptSecret(account.accessToken), range.startDate, range.endDate);
    returned = [...byId.values()];
  }

  const syncedMatches = returned.filter((t) => syncedIds.has(t.transaction_id));
  const reportMatches = returned.filter((t) => reportIds.has(t.transaction_id));
  const details = [...syncedMatches, ...reportMatches].map(mapTransactionDetail);

  return {
    dryRun,
    syncedFilled,
    syncedCandidates: syncedIds.size,
    reportCandidates: reportIds.size,
    plaidReturned: returned.length,
    plaidKnown: returned.filter((t) => knownIds.has(t.transaction_id)).length,
    syncedMatched: syncedMatches.length,
    reportMatched: reportMatches.length,
    written: dryRun ? 0 : await insertDetails(details, account.userId),
    filled: countFilled(details),
  };
};
