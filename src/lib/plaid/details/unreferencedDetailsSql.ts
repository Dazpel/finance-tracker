import { Prisma } from '@generated/prisma/client';

// Deletes the user's details whose transaction_id no synced row and no report row of that user
// has. Raw SQL because Prisma has no relation between these tables. One statement, so a report
// approved just before it runs is seen.
export const deleteUnreferencedDetailsSql = (userId: string): Prisma.Sql => Prisma.sql`
  DELETE FROM "PlaidTransactionDetail" AS detail
  WHERE detail."userId" = ${userId}
    AND NOT EXISTS (
      SELECT 1 FROM "SyncedTransaction" AS synced
      WHERE synced."userId" = detail."userId" AND synced."transaction_id" = detail."transaction_id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "Transaction" AS report_row
      WHERE report_row."userId" = detail."userId" AND report_row."transaction_id" = detail."transaction_id"
    )`;
