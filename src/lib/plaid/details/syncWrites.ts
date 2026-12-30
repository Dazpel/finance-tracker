import type { Transaction } from 'plaid/legacy';
import { Prisma } from '@generated/prisma/client';
import prisma from '@lib/prisma/prismaClient';
import { mapTransactionDetail } from './mapTransactionDetail';
import { deleteUnreferencedDetailsSql } from './unreferencedDetailsSql';

// Replaces the detail rows in bulk: two statements however many transactions there are.
export const replaceDetailOps = (
  transactions: Transaction[],
  userId: string
): Prisma.PrismaPromise<unknown>[] => {
  if (!transactions.length) return [];

  // Plaid can list one transaction as both added and modified; the later one wins.
  const byId = new Map(transactions.map((t) => [t.transaction_id, t]));
  const data = [...byId.values()].map((t) => ({ ...mapTransactionDetail(t), userId }));

  return [
    prisma.plaidTransactionDetail.deleteMany({
      where: { userId, transaction_id: { in: [...byId.keys()] } },
    }),
    prisma.plaidTransactionDetail.createMany({ data, skipDuplicates: true }),
  ];
};

// A report can still hold a removed transaction, and its details are shown there, so those stay.
// Put it after the delete of the synced rows, in the same transaction. `removedIds` must not be empty.
export const removeDetailsOp = (userId: string, removedIds: string[]): Prisma.PrismaPromise<unknown> =>
  prisma.$executeRaw`${deleteUnreferencedDetailsSql(userId)}
    AND detail."transaction_id" IN (${Prisma.join(removedIds)})`;
