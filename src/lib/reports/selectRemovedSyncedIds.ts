type SyncedRow = { id: string; transaction_id: string };
type TransactionIds = { has: (transactionId: string) => boolean };

// Pure. Which SyncedTransaction rows did the user remove on the edit page?
// Only rows the page had loaded and that are gone from the submitted list. A
// row it never loaded (synced while the page was open) is not a removal.
//
// `liveRows` must already be scoped to the user and month: ids from the client
// only filter that list, so they can never bring another row in.
export const selectRemovedSyncedIds = (
  liveRows: SyncedRow[],
  submittedIds: TransactionIds,
  loadedIds: TransactionIds
): string[] =>
  liveRows
    .filter((row) => loadedIds.has(row.transaction_id) && !submittedIds.has(row.transaction_id))
    .map((row) => row.id);
