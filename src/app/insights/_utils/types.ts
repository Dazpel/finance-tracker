import type { Transaction } from '@generated/prisma/browser';

// `not-found` covers malformed, unknown and not-owned reports alike: the caller
// must not be able to tell which one it was.
export type ReportInsights =
  | { status: 'ok'; reportName: string; transactions: Transaction[] }
  | { status: 'not-found' };

export type InsightsSearchParams = {
  reportId?: string | string[];
  reportType?: string | string[];
};

export type InsightsData =
  | { status: 'ok'; earliestYear: number; report?: ReportInsights }
  | { status: 'unauthorized' }
  | { status: 'error' };
