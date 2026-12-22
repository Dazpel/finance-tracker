import type { SyncedTransaction } from '@generated/prisma/client';
import {
  CARD_PAYMENT_ROOTS,
  CREDIT_CARD_PAYMENT_SEGMENT,
  OWN_ACCOUNT_TRANSFER_SEGMENTS,
  TRANSFER_ROOT,
} from './constants';

// True when a synced row is a transfer between the user's own accounts or a
// credit-card payment, judged from the legacy Plaid category path. Such rows
// are excluded from report totals so the same money is not counted twice.
// A category the user chose explicitly (categorySource 'user') always wins.
export function isTransfer(
  row: Pick<SyncedTransaction, 'category'> & {
    categorySource?: SyncedTransaction['categorySource'] | null;
  }
): boolean {
  if (row.categorySource === 'user') return false;

  const path = (row.category ?? []).map((s) => s.trim().toLowerCase());
  const root = path[0];
  if (!root) return false;

  if (CARD_PAYMENT_ROOTS.includes(root) && path.includes(CREDIT_CARD_PAYMENT_SEGMENT)) {
    return true;
  }

  if (root !== TRANSFER_ROOT) return false;
  return path.some((segment) => OWN_ACCOUNT_TRANSFER_SEGMENTS.includes(segment));
}
