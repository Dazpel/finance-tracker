import type { RecurringReportInput } from '@lib/validation/reportSchemas';

const toCents = (amount: number) => Math.round(Math.abs(amount) * 100);

const sumCents = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + toCents(row.amount), 0);

// Pure. The list a row is in gives its direction, so only its size counts (Plaid
// inflows are negative, the create page sends positive amounts). `total` is what
// is left each month: negative when more goes out than comes in.
export const sumRecurringTotals = ({ inflowTransactions, outflowTransactions }: RecurringReportInput) => {
  const inflow = sumCents(inflowTransactions);
  const outflow = sumCents(outflowTransactions);

  return { inflow: inflow / 100, outflow: outflow / 100, total: (inflow - outflow) / 100 };
};
