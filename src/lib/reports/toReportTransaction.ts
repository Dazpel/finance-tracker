import type { SyncedTransaction, Transaction } from '@generated/prisma/client';
import { resolveAmount, resolveCategory } from './draftReport';

// Shapes a live row of an open (draft or pending) month like the frozen rows an
// approved report has, with the user's corrections applied.
export const toReportTransaction = (row: SyncedTransaction, reportId: string): Transaction => ({
  id: row.id,
  legacyId: null,
  reportId,
  userId: row.userId,
  account_id: row.account_id,
  transaction_id: row.transaction_id,
  name: row.name?.trim() ? row.name : (row.merchant_name ?? ''),
  amount: resolveAmount(row),
  date: row.date,
  category: [resolveCategory(row)],
  notes: row.notes,
  createdAt: row.createdAt,
});
