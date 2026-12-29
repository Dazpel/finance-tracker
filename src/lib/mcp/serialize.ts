import { EXPENSE_KEY_TO_DISPLAY, type ExpenseKey } from '@lib/notifications/expenseKeys';
import { toKind } from '@lib/spending/summarize';
import type { SummaryGroup } from '@lib/spending/summaryTypes';
import type { EffectiveTransaction } from '@lib/spending/types';
import { toCents } from 'utils/reportAmounts';
import { MAX_TEXT_LENGTH, UNKNOWN_MERCHANT } from './constants';
import type { ListTransactionsOutput } from './schemas';

/** Shortens text that comes from banks. Counts code points, so an emoji is never cut in half. */
export const truncateText = (text: string) =>
  text.length <= MAX_TEXT_LENGTH ? text : Array.from(text).slice(0, MAX_TEXT_LENGTH).join('');

const truncateOrNull = (text: string | null) => (text?.trim() ? truncateText(text) : null);

export const toListedTransaction = (row: EffectiveTransaction): ListTransactionsOutput['transactions'][number] => ({
  date: row.date,
  name: truncateText(row.name),
  merchant: truncateOrNull(row.merchant),
  amount: Math.abs(row.amount),
  kind: toKind(row),
  category: row.category,
  institution: truncateOrNull(row.institution),
  pending: row.pending,
});

// Only a merchant key can be long or empty.
export const toSummaryGroup = (group: SummaryGroup): SummaryGroup => ({
  ...group,
  key: truncateText(group.key) || UNKNOWN_MERCHANT,
});

/** Clients differ in which of the two they read, so both carry the same data. */
export const toToolResult = <T extends object>(result: T) => ({
  structuredContent: result,
  content: [{ type: 'text' as const, text: JSON.stringify(result) }],
});

export const toToolError = (message: string) => ({
  isError: true as const,
  content: [{ type: 'text' as const, text: message }],
});

/**
 * A limit of 0 or less means the category has no limit, as in `levelsCrossed`.
 * A null amount means the month has no report, so what was spent is unknown.
 */
export function toBudgetCategory(key: ExpenseKey, spentAmount: number | null, limit: number) {
  const category = EXPENSE_KEY_TO_DISPLAY[key];
  const threshold = limit > 0 ? toCents(limit) : null;
  if (spentAmount === null) return { category, spent: null, threshold, remaining: null, status: 'no_data' as const };

  const spent = toCents(spentAmount);
  if (threshold === null) return { category, spent, threshold, remaining: null, status: 'no_limit' as const };

  const status = spent > threshold ? ('over' as const) : ('under' as const);
  return { category, spent, threshold, remaining: toCents(threshold - spent), status };
}
