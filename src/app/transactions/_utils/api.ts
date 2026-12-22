import axios from 'axios';
import type { DateRange } from '@components/DateRangePicker/DateRangePicker';
import { fetchJson } from 'utils/fetchJson';
import { TransactionWithNotes } from 'utils/types';

// Throws when the check fails, so a failure is never read as "no accounts connected".
export const fetchHasConnectedAccounts = async (): Promise<boolean> => {
  const { isAccessTokenValid } = await fetchJson<{ isAccessTokenValid: boolean }>(
    '/api/accessToken/checkValid'
  );
  return isAccessTokenValid;
};

export const fetchPlaidTransactions = async ({ startDate, endDate }: DateRange) => {
  const params = new URLSearchParams({ startDate, endDate });
  const { transactions } = await fetchJson<{ transactions: TransactionWithNotes[] }>(
    `/api/plaid/getTransactions?${params}`
  );
  return transactions;
};

// Totals are not sent: the server recomputes them from the transactions.
export const createReport = async (
  transactions: TransactionWithNotes[],
  reportName: string
): Promise<boolean> => {
  const res = await axios.post('/api/prisma/reports/create', { transactions, reportName });
  return Boolean(res.data?.success);
};
