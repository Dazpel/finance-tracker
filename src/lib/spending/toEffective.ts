import type { SyncedTransaction, Transaction } from '@generated/prisma/client';
import { normalizeCategory, resolveAmount, resolveCategory } from '@lib/reports/draftReport';
import type { EffectiveTransaction } from './types';

export const fromFrozenRow = (row: Transaction): EffectiveTransaction => ({
  id: row.id,
  transactionId: row.transaction_id,
  date: row.date,
  name: row.name,
  merchant: null,
  institution: null,
  pending: false,
  category: normalizeCategory(row.category[0]),
  amount: row.amount,
  source: 'frozen',
});

// The name falls back to the merchant, as it does when a report is approved.
export const fromLiveRow = (row: SyncedTransaction, institution: string | null): EffectiveTransaction => ({
  id: row.id,
  transactionId: row.transaction_id,
  date: row.date,
  name: row.name?.trim() ? row.name : (row.merchant_name ?? ''),
  merchant: row.merchant_name,
  institution,
  pending: row.pending,
  category: resolveCategory(row),
  amount: resolveAmount(row),
  source: 'live',
});
