import type { Transaction } from "@generated/prisma/client";
import { TransactionWithNotes } from "utils/types";

type EditableFields = Pick<
  Transaction,
  "transaction_id" | "account_id" | "name" | "amount" | "date" | "category" | "notes"
>;

// `data` of getTransactions: annual reports hold their rows on the child reports.
type ReportTransactionsData = {
  transactions?: EditableFields[];
  childReports?: { transactions: EditableFields[] }[];
};

// Keeps only the fields the editor uses, so internal ids stay on the server.
export const toEditableTransactions = (data: ReportTransactionsData): TransactionWithNotes[] => {
  const rows = data.transactions ?? data.childReports?.flatMap((child) => child.transactions) ?? [];

  return rows.map(
    ({ transaction_id, account_id, name, amount, date, category, notes }) =>
      ({
        transaction_id,
        account_id,
        name,
        amount,
        date,
        category,
        notes: notes ?? undefined,
      }) as TransactionWithNotes
  );
};
