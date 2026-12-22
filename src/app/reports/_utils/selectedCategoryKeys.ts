import { TransactionWithNotes } from 'utils/types';

// Initial TransactionsTable selection state: transaction_id -> its category.
export const buildSelectedCategoryKeys = (transactions: TransactionWithNotes[]): Set<string> => {
  const keys = transactions.reduce<Record<string, Set<string>>>((acc, transaction) => {
    const category = transaction.category?.[0]?.replace('and', '&').toLocaleLowerCase();
    acc[transaction.transaction_id] = new Set([category ?? 'others']);
    return acc;
  }, {});

  // The table types this record as a Set but only ever reads it by key.
  return keys as unknown as Set<string>;
};
