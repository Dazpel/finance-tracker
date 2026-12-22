import { TransactionStream } from "plaid/legacy";
import { fetchJson } from "utils/fetchJson";

type RecurringTransactions = {
  inflowTransactions: TransactionStream[];
  outflowTransactions: TransactionStream[];
};

// Throws on any failure, including a report that no longer exists.
export async function fetchRecurringTransactions(reportId: string): Promise<RecurringTransactions> {
  const { response } = await fetchJson<{ response: { data: RecurringTransactions | null } }>(
    `/api/prisma/transactions/getRecurring?reportId=${reportId}`
  );
  if (!response.data) throw new Error("Report not found");

  return response.data;
}
