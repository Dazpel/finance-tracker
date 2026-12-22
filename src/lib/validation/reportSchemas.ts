import { z } from 'zod';
import { ReportStatus } from '@generated/prisma/browser';
import { REPORT_TOTAL_KEYS } from '@lib/reports/ownedReports/constants';
import { UuidSchema } from './uuidSchemas';

export const REPORT_NAME_MAX_LENGTH = 500;
export const TRANSACTION_TEXT_MAX_LENGTH = 5_000;
export const TRANSACTION_NOTES_MAX_LENGTH = 20_000;
export const MAX_REPORT_TRANSACTIONS = 10_000;
export const MAX_RECURRING_TRANSACTIONS = 1_000;

// These schemas replay data the app already stored or fetched (Plaid rows, CSV
// imports, old reports), so they check types and sizes, not style. A stricter
// rule would make an existing report impossible to save.

// Postgres text columns cannot store a NUL character.
const text = (max: number) =>
  z.string().max(max).refine((value) => !value.includes('\0'), 'Invalid character');

const ReportNameSchema = text(REPORT_NAME_MAX_LENGTH).min(1);

// Unknown keys (id, userId, reportId, other Plaid fields) are dropped by z.object.
export const ReportTransactionSchema = z.object({
  transaction_id: text(TRANSACTION_TEXT_MAX_LENGTH),
  account_id: text(TRANSACTION_TEXT_MAX_LENGTH),
  // Rows added on the Transactions page only carry original_description.
  name: text(TRANSACTION_TEXT_MAX_LENGTH).nullish(),
  original_description: text(TRANSACTION_TEXT_MAX_LENGTH).nullish(),
  amount: z.number(),
  // Not checked as a calendar date: a cleared date input sends '' and CSV dates
  // in an unrecognized format are stored as typed.
  date: text(64),
  category: z.array(text(TRANSACTION_TEXT_MAX_LENGTH)).max(20).nullish(),
  notes: text(TRANSACTION_NOTES_MAX_LENGTH).nullish(),
});

export type ReportTransactionInput = z.infer<typeof ReportTransactionSchema>;

export const CreateReportBodySchema = z.object({
  reportName: ReportNameSchema,
  transactions: z.array(ReportTransactionSchema).max(MAX_REPORT_TRANSACTIONS),
});

// What the edit page started from. Untrusted: it can only make a save write less
// (or be refused), never reach a row the user does not own.
const LoadedReportSchema = z.object({
  status: z.enum(ReportStatus),
  updatedAt: z.iso.datetime(),
  rows: z.array(ReportTransactionSchema.pick({ transaction_id: true, category: true, amount: true, notes: true }))
    .max(MAX_REPORT_TRANSACTIONS),
});

export type LoadedReport = z.infer<typeof LoadedReportSchema>;

export const UpdateReportBodySchema = CreateReportBodySchema.extend({
  reportId: UuidSchema,
  // Missing only in a tab opened before this field existed; updateReport asks
  // that tab to reload.
  loaded: LoadedReportSchema.optional(),
});

// The totals the approve dialog showed. Unknown keys are rejected: a misspelled
// one would otherwise silently not be compared.
export const ApproveReportBodySchema = z.object({
  displayedTotals: z.partialRecord(z.enum(REPORT_TOTAL_KEYS), z.number()).optional(),
});

const RecurringTransactionSchema = z.object({
  account_id: text(TRANSACTION_TEXT_MAX_LENGTH),
  stream_id: text(TRANSACTION_TEXT_MAX_LENGTH),
  description: text(TRANSACTION_TEXT_MAX_LENGTH),
  amount: z.number(),
  last_date: text(64),
  frequency: text(64),
});

const RecurringTransactionsSchema = z.array(RecurringTransactionSchema).max(MAX_RECURRING_TRANSACTIONS);

export type RecurringTransactionInput = z.infer<typeof RecurringTransactionSchema>;

// The client also sends its own totals; they are dropped here and recomputed.
const RecurringReportDataSchema = z.object({
  inflowTransactions: RecurringTransactionsSchema,
  outflowTransactions: RecurringTransactionsSchema,
});

export type RecurringReportInput = z.infer<typeof RecurringReportDataSchema>;

export const CreateRecurringReportBodySchema = z.object({
  reportName: ReportNameSchema,
  reportData: RecurringReportDataSchema,
});
