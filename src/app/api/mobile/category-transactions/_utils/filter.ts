import type { SyncedTransaction, Transaction } from "@generated/prisma/browser";
import { normalizeCategory, resolveCategory } from "@lib/reports/draftReport";
import { filterLiveRows } from "@lib/spending/filterLive";

export function filterFrozenByCategory(
  rows: Transaction[],
  canonicalCategoryName: string
): Transaction[] {
  return rows.filter(
    (r) => normalizeCategory(r.category?.[0]) === canonicalCategoryName
  );
}

// Keeps the rows that count (filterLiveRows), then resolves the effective category
// via resolveCategory (respects userCategoryOverride). Skips the same soft-deleted
// rows and transfers as computeReportTotals. Unlike it, also drops pending rows
// superseded by a posted one, so while such a pair exists this list can add up to
// less than the report total.
export function filterAndResolve(
  rows: SyncedTransaction[],
  canonicalCategoryName: string
): SyncedTransaction[] {
  return filterLiveRows(rows).filter((t) => resolveCategory(t) === canonicalCategoryName);
}
