import type { SyncedTransaction } from '@generated/prisma/browser';
import type { CanonicalCategory } from '@lib/categories';

// Unreviewed rows that one answer can settle: same merchant, flow and shown category.
export type ReviewGroup = {
  id: string;
  merchant: string;
  category: string;
  // Signed, in Plaid's convention: money out is positive.
  total: number;
  rows: SyncedTransaction[];
};

// NOT_FOUND also covers reports that never have a queue: annual and hand-made ones.
export type ReviewFailure = { ok: false; reason: 'NOT_FOUND' | 'APPROVED' };

export type ReviewReportResult = { ok: true; month: number; year: number } | ReviewFailure;

export type ReviewQueueResult =
  | { ok: true; monthKey: string; unreviewedCount: number; groups: ReviewGroup[] }
  | ReviewFailure;

export type SaveReviewParams = {
  userId: string;
  reportId: string;
  ids: string[];
  // What the user saw when answering. Rows that show something else by now are skipped.
  shownCategory: CanonicalCategory;
  category: CanonicalCategory;
};

export type SaveReviewResult = { ok: true; updated: number; skipped: number } | ReviewFailure;
