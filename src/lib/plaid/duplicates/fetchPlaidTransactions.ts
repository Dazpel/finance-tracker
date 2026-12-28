import type { Transaction } from 'plaid/legacy';
import { plaidClient } from '@lib/plaid';
import { PLAID_PAGE_SIZE } from './constants';
import type { PlaidSource } from './types';

export type PlaidTransactions = { byId: Map<string, Transaction>; source: PlaidSource };

// Every transaction Plaid returns now for these dates. Throws when the list is
// incomplete: a missing page would look like transactions that Plaid removed.
export const fetchPlaidTransactions = async (
  accessToken: string,
  startDate: string,
  endDate: string
): Promise<PlaidTransactions> => {
  const byId = new Map<string, Transaction>();
  const source: PlaidSource = { itemId: null, institutionId: null, requestIds: [], checkedAt: '' };
  let offset = 0;
  let total = 0;

  do {
    const { data } = await plaidClient.transactionsGet({
      access_token: accessToken,
      start_date: startDate,
      end_date: endDate,
      options: { offset, count: PLAID_PAGE_SIZE, include_original_description: true },
    });
    data.transactions.forEach((t) => byId.set(t.transaction_id, t));
    source.itemId = data.item?.item_id ?? source.itemId;
    source.institutionId = data.item?.institution_id ?? source.institutionId;
    source.requestIds.push(data.request_id);
    offset += data.transactions.length;
    total = data.total_transactions;
    if (data.transactions.length === 0) break;
  } while (offset < total);

  if (byId.size < total) throw new Error('Plaid returned an incomplete transaction list');
  return { byId, source: { ...source, checkedAt: new Date().toISOString() } };
};
