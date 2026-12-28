import { NextResponse } from 'next/server';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import { decryptSecret } from '@lib/crypto/decryptSecret';
import { LOOKBACK_DAYS } from '@lib/plaid/duplicates/constants';
import { fetchPlaidTransactions } from '@lib/plaid/duplicates/fetchPlaidTransactions';
import { checkPair, findLateCopies, getCheckRange, isCountedTwice, isHiddenPair } from '@lib/plaid/duplicates/helpers';
import type { DuplicateCheckConnection } from '@lib/plaid/duplicates/types';
import prisma from '@lib/prisma/prismaClient';
import { toLoggableError } from 'utils/errorLogging';

export const maxDuration = 60;

// Read-only: compares saved duplicates with what Plaid returns now. Changes neither side.
export async function GET() {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const now = new Date();
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

    const [accounts, rows] = await Promise.all([
      prisma.plaidAccount.findMany({
        where: { userId: user.id },
        select: { id: true, institutionName: true, accessToken: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.syncedTransaction.findMany({
        where: {
          userId: user.id,
          pending: false,
          date: { gte: since.toISOString().slice(0, 10) },
        },
        select: {
          plaidAccountId: true,
          account_id: true,
          transaction_id: true,
          userSoftDeleted: true,
          category: true,
          categorySource: true,
          pending_transaction_id: true,
          name: true,
          amount: true,
          date: true,
          createdAt: true,
        },
        orderBy: { date: 'desc' },
      }),
    ]);

    const allPairs = findLateCopies(rows);

    const connections: DuplicateCheckConnection[] = await Promise.all(
      accounts.map(async ({ id, institutionName, accessToken }) => {
        const pairs = allPairs.filter(({ original }) => original.plaidAccountId === id);
        const base = {
          plaidAccountId: id,
          institutionName,
          pairsFound: pairs.length,
          pairsCountedTwice: pairs.filter(isCountedTwice).length,
          pairsHidden: pairs.filter(isHiddenPair).length,
        };
        if (pairs.length === 0) return { ...base, error: null, source: null, pairs: [] };

        try {
          const { startDate, endDate } = getCheckRange(pairs, now);
          const { byId, source } = await fetchPlaidTransactions(decryptSecret(accessToken), startDate, endDate);
          return { ...base, error: null, source, pairs: pairs.map((pair) => checkPair(pair, byId)) };
        } catch (error) {
          console.error('Plaid duplicate check failed for account=%s:', id, toLoggableError(error));
          const code = (error as { response?: { data?: { error_code?: string } } })?.response?.data?.error_code;
          return { ...base, error: code ?? 'Could not read transactions from Plaid', source: null, pairs: [] };
        }
      })
    );

    return NextResponse.json({ success: true, connections });
  } catch (error) {
    console.error('Plaid duplicate check error:', toLoggableError(error));
    return NextResponse.json({ success: false, error: 'Failed to check duplicates' }, { status: 500 });
  }
}
