import type { SyncedTransaction } from '@generated/prisma/browser';
import { makeCorrectionKey } from '@lib/ai/correction-lookup';
import { resolveAmount, resolveCategory } from '@lib/reports/draftReport';
import type { ReviewGroup } from './types';

const compareText = (a: string, b: string): number => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

const newestFirst = (a: SyncedTransaction, b: SyncedTransaction): number =>
  compareText(b.date, a.date) || compareText(b.id, a.id);

const largestFirst = (a: ReviewGroup, b: ReviewGroup): number =>
  Math.abs(b.total) - Math.abs(a.total) || a.merchant.localeCompare(b.merchant);

const sumAmounts = (rows: SyncedTransaction[]): number =>
  Number(rows.reduce((sum, row) => sum + resolveAmount(row), 0).toFixed(2));

// Pure. Groups rows by merchant, flow and shown category. Merchants without a
// correction key (Venmo, "SQ ...") stay one row per group: each payment can be
// something different.
export function groupUnreviewed(rows: SyncedTransaction[]): ReviewGroup[] {
  const groups = new Map<string, ReviewGroup>();

  for (const row of [...rows].sort(newestFirst)) {
    const category = resolveCategory(row);
    const key = makeCorrectionKey({ merchantName: row.merchant_name, name: row.name, amount: row.amount });
    const id = key ? `${key}|${category}` : row.id;

    const group = groups.get(id);
    if (group) {
      group.rows.push(row);
      continue;
    }

    const merchant = row.merchant_name?.trim() || row.name.trim();
    groups.set(id, { id, merchant, category, total: 0, rows: [row] });
  }

  return [...groups.values()]
    .map((group) => ({ ...group, total: sumAmounts(group.rows) }))
    .sort(largestFirst);
}
