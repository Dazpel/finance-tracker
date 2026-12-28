export type DateRange = { startDate: string; endDate: string };

export type EffectiveTransaction = {
  id: string;
  transactionId: string;
  date: string;
  name: string;
  // Only live rows store these; both are null on frozen rows.
  merchant: string | null;
  institution: string | null;
  pending: boolean;
  category: string;
  // Stored sign: expenses positive, revenue negative.
  amount: number;
  source: 'frozen' | 'live';
};

export type EffectiveSpending = {
  transactions: EffectiveTransaction[];
  // Months of the range (YYYY-MM, ascending) whose bank data is missing or only partly synced.
  incompleteMonths: string[];
};
