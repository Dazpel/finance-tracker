import type { SyncedTransaction } from '@generated/prisma/browser';
import { isTransfer } from '@lib/reports/transfers/isTransfer';

// The live rows that count towards spending:
//   - Drop pending rows superseded by a posted counterpart (Plaid pending→posted
//     transition where the `removed` event for the pending row hasn't arrived yet).
//   - Skip userSoftDeleted rows.
//   - Skip own-account transfers / card payments (isTransfer), which the totals exclude.
//
// Dedupe runs before the other steps so the decision is based on Plaid's
// authoritative pending_transaction_id link, not on an edit made to one side of
// the pair. It only sees the rows it is given: pass whole calendar months.
export function filterLiveRows(rows: SyncedTransaction[]): SyncedTransaction[] {
  const supersededPendingIds = new Set<string>();
  for (const r of rows) {
    if (!r.pending && r.pending_transaction_id) {
      supersededPendingIds.add(r.pending_transaction_id);
    }
  }

  return rows.filter((r) => {
    if (r.pending && supersededPendingIds.has(r.transaction_id)) return false;
    return !r.userSoftDeleted && !isTransfer(r);
  });
}
