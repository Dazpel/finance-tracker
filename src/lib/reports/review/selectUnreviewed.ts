import type { SyncedTransaction } from '@generated/prisma/browser';
import { filterLiveRows } from '@lib/spending/filterLive';

// Pure. The posted rows whose category is still a guess: set by the AI, or not set at
// all. Older overrides without a source are left out, since nobody recorded who chose them.
//
// Pending rows wait until they post. The bank may only then label one as a transfer or
// card payment, and a saved answer would override that and count it as spending.
export function selectUnreviewed(monthRows: SyncedTransaction[]): SyncedTransaction[] {
  return filterLiveRows(monthRows).filter(
    (row) => !row.pending && (row.categorySource === 'ai' || !row.userCategoryOverride)
  );
}
