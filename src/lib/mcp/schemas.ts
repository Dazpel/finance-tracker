import { z } from 'zod';
import { CANONICAL_CATEGORIES } from '@lib/categories';
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_TOP_N,
  MAX_LIST_LIMIT,
  MAX_RANGE_YEARS,
  MAX_SEARCH_LENGTH,
  MAX_TOP_N,
} from './constants';

// Without `abort`, the range checks would also run on a malformed date and add a second, misleading message.
const isoDate = z.iso.date({ error: 'Must be a real date written as YYYY-MM-DD', abort: true });

export const dateRangeFields = {
  start_date: isoDate.describe('First day, YYYY-MM-DD, inclusive.'),
  end_date: isoDate.describe('Last day, YYYY-MM-DD, inclusive. The range can cover at most 24 months.'),
};

type DateRangeInput = { start_date: string; end_date: string };

const addYears = (date: string, years: number) =>
  `${String(Number(date.slice(0, 4)) + years).padStart(4, '0')}${date.slice(4)}`;

/** Adds the checks that need both dates. ISO dates sort as text, so they are compared as text. */
export const withDateRangeChecks = <T extends z.ZodType<DateRangeInput>>(schema: T) =>
  schema
    .refine((range) => range.start_date <= range.end_date, 'end_date must be on or after start_date')
    .refine(
      (range) => range.end_date < addYears(range.start_date, MAX_RANGE_YEARS),
      'The date range can cover at most 24 months'
    );

const VALID_CATEGORIES = `Valid names: ${CANONICAL_CATEGORIES.join(', ')}`;

const category = z.string().transform((value, ctx) => {
  const match = CANONICAL_CATEGORIES.find((name) => name.toLowerCase() === value.toLowerCase());
  if (match) return match;
  ctx.addIssue({ code: 'custom', message: `Unknown category. ${VALID_CATEGORIES}` });
  return z.NEVER;
});

const incompleteMonths = z
  .array(z.string())
  .describe(
    'Months (YYYY-MM) in the range whose figures may be missing or partial, because the bank data for them is ' +
      "unavailable or only partly synced. Totals for those months can be lower than the app's reports; " +
      "get_budget_status shows the app's stored totals for a month."
  );

export const spendingSummaryInput = withDateRangeChecks(
  z.object({
    ...dateRangeFields,
    group_by: z.enum(['category', 'merchant', 'month']).default('category').describe('How to group the expenses.'),
    top_n: z
      .number()
      .int()
      .min(1)
      .max(MAX_TOP_N)
      .default(DEFAULT_TOP_N)
      .describe('How many of the largest groups to return. Ignored for group_by month, which returns every month.'),
  })
);

export const spendingSummaryOutput = z.object({
  start_date: z.string(),
  end_date: z.string(),
  group_by: z.enum(['category', 'merchant', 'month']),
  expenses: z.number().describe('Total spending net of refunds. Negative when refunds exceed spending.'),
  income: z.number(),
  groups: z.array(
    z.object({
      key: z.string(),
      amount: z.number().describe('Spending net of refunds.'),
      count: z.number().int().describe('Number of transactions.'),
    })
  ),
  total_groups: z.number().int().describe('Number of groups before top_n was applied.'),
  incomplete_months: incompleteMonths,
});

export const listTransactionsInput = withDateRangeChecks(
  z.object({
    ...dateRangeFields,
    category: category.optional().describe(`Only this category. ${VALID_CATEGORIES}`),
    search: z
      .string()
      .trim()
      .min(1)
      .max(MAX_SEARCH_LENGTH)
      .optional()
      .describe('Only transactions whose name or merchant contains this text, in any case.'),
    limit: z.number().int().min(1).max(MAX_LIST_LIMIT).default(DEFAULT_LIST_LIMIT).describe('Rows per page.'),
    cursor: z.string().optional().describe('next_cursor of the previous page, sent with the same other inputs.'),
  })
);

export const listTransactionsOutput = z.object({
  start_date: z.string(),
  end_date: z.string(),
  transactions: z.array(
    z.object({
      date: z.string(),
      name: z.string(),
      merchant: z.string().nullable(),
      amount: z.number().describe('Always positive; kind gives the direction.'),
      kind: z.enum(['expense', 'refund', 'income']),
      category: z.string(),
      institution: z.string().nullable(),
      pending: z.boolean(),
    })
  ),
  total_matched: z.number().int().describe('Number of matching transactions on all pages.'),
  next_cursor: z.string().nullable().describe('null on the last page.'),
  incomplete_months: incompleteMonths,
});

export type SpendingSummaryOutput = z.infer<typeof spendingSummaryOutput>;
export type ListTransactionsOutput = z.infer<typeof listTransactionsOutput>;

// The current month is filled in by the tool: a default here would be published as a fixed value.
export const budgetStatusInput = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be a real month written as YYYY-MM')
    .optional()
    .describe('Month, YYYY-MM. Always pass it: the default is the current month in UTC.'),
});

export const budgetStatusOutput = z.object({
  month: z.string(),
  report_status: z
    .string()
    .nullable()
    .describe(
      "Status of the month's report. null means there is no budget data for the month, not that nothing was spent: " +
        "use get_spending_summary for that month's spending."
    ),
  categories: z.array(
    z.object({
      category: z.string(),
      spent: z
        .number()
        .nullable()
        .describe(
          'Spending net of refunds. null when report_status is null: the amount is unknown here, not zero, so ' +
            'use get_spending_summary.'
        ),
      threshold: z.number().nullable().describe('Monthly limit. null when the category has no limit.'),
      remaining: z
        .number()
        .nullable()
        .describe('threshold minus spent. Negative when over the limit, null when either is null.'),
      status: z.enum(['over', 'under', 'no_limit', 'no_data']),
    })
  ),
});

export type BudgetStatusOutput = z.infer<typeof budgetStatusOutput>;
