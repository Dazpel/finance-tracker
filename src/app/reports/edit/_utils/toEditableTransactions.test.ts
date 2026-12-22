import { describe, expect, it } from "vitest";
import { toEditableTransactions } from "./toEditableTransactions";

const row = (transaction_id: string) => ({
  id: "internal-id",
  userId: "user-1",
  reportId: "report-1",
  transaction_id,
  account_id: "acc-1",
  name: "Store",
  amount: 5,
  date: "2026-12-05",
  category: ["Shopping"],
  notes: null,
});

describe("toEditableTransactions", () => {
  it("keeps only the fields the editor needs", () => {
    expect(toEditableTransactions({ transactions: [row("tx-1")] })).toEqual([
      {
        transaction_id: "tx-1",
        account_id: "acc-1",
        name: "Store",
        amount: 5,
        date: "2026-12-05",
        category: ["Shopping"],
        notes: undefined,
      },
    ]);
  });

  it("flattens the child reports of an annual report", () => {
    const data = { childReports: [{ transactions: [row("tx-1")] }, { transactions: [row("tx-2")] }] };
    expect(toEditableTransactions(data).map((t) => t.transaction_id)).toEqual(["tx-1", "tx-2"]);
  });
});
