import type { Prisma } from '@generated/prisma/client';

// What one Plaid transaction fills in on its detail row.
export type TransactionDetailFields = Omit<
  Prisma.PlaidTransactionDetailUncheckedCreateInput,
  'id' | 'userId' | 'createdAt' | 'updatedAt'
>;

export type FillField =
  | 'logo'
  | 'website'
  | 'location'
  | 'coordinates'
  | 'clockTime'
  | 'paymentChannel'
  | 'counterparties'
  | 'detailedCategory';

export type RefillResult = {
  dryRun: boolean;
  // This connection's synced rows that already have a detail row.
  syncedFilled: number;
  // The ones that have none.
  syncedCandidates: number;
  // The user's report rows that have none, beyond the synced ones. They can belong to any connection.
  reportCandidates: number;
  plaidReturned: number;
  // Of those, the ones we already hold as a synced row of this connection or a report row.
  plaidKnown: number;
  syncedMatched: number;
  reportMatched: number;
  // 0 on a dry run.
  written: number;
  // Over the matched rows.
  filled: Record<FillField, number>;
};

export type RefillResponse = { success: true; result: RefillResult } | { success: false; error: string };
