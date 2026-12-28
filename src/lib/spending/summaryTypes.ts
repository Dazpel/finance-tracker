export type TransactionKind = 'expense' | 'refund' | 'income';

export type SummaryGroupBy = 'category' | 'merchant' | 'month';

export type SummaryOptions = { groupBy: SummaryGroupBy; topN: number };

// `amount` is net of refunds, so it is negative when refunds exceed spending.
export type SummaryGroup = { key: string; amount: number; count: number };

// `income` is positive; `expenses` is positive unless refunds exceed spending.
export type SpendingSummary = { expenses: number; income: number; groups: SummaryGroup[] };
