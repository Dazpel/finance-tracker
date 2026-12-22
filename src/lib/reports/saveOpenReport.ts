import type { Prisma, SyncedTransaction } from '@generated/prisma/client';
import type { UserCorrection } from '@lib/ai/correction-lookup';
import { propagateCorrections } from '@lib/ai/correction-lookup/propagateCorrection';
import { isCanonicalCategory } from '@lib/categories';
import type { LoadedReport, ReportTransactionInput } from '@lib/validation/reportSchemas';
import { LOCAL_ACCOUNT_ID } from 'utils/constants';
import { hasLostAllRows } from './compareTotals';
import { OPEN_REPORT_STATUSES } from './constants';
import { diffSyncedEdit } from './diffSyncedEdit';
import { computeReportTotals, monthDateRange, type DraftMonth } from './draftReport';
import { REPORT_TOTALS_SELECT } from './ownedReports/constants';
import { selectRemovedSyncedIds } from './selectRemovedSyncedIds';

type RowUpdate = { id: string; data: Prisma.SyncedTransactionUpdateManyMutationInput };

// Pure. Only rows that are live, were loaded by the page and are still in the
// submitted list can be updated, and only in the fields the user changed.
const collectEdits = (
  liveRows: SyncedTransaction[],
  submitted: Map<string, ReportTransactionInput>,
  loaded: Map<string, LoadedReport['rows'][number]>
) => {
  const updates: RowUpdate[] = [];
  const corrections: UserCorrection[] = [];

  for (const row of liveRows) {
    const edited = submitted.get(row.transaction_id);
    const before = loaded.get(row.transaction_id);
    if (!edited || !before) continue;

    const patch = diffSyncedEdit(row, before, edited);
    const data = { ...patch.category, ...patch.amount, ...patch.notes };
    if (Object.keys(data).length === 0) continue;
    updates.push({ id: row.id, data });

    const category = patch.category?.userCategoryOverride;
    if (category && isCanonicalCategory(category)) {
      corrections.push({
        id: row.id,
        merchantName: row.merchant_name,
        name: row.name,
        amount: row.amount,
        date: row.date,
        category,
      });
    }
  }

  return { updates, corrections };
};

// Saves the edit page of a DRAFT or PENDING_APPROVAL month, whose rows live in
// SyncedTransaction. Runs inside the caller's transaction. Returns false, with
// nothing written to rows or totals, when the report no longer is what the page
// loaded; the caller must then roll back.
//
// Removed rows are soft-deleted. Manually added rows (LOCAL_ACCOUNT_ID) have no
// SyncedTransaction to attach to and are skipped; the UI does not offer them here.
export const saveOpenReport = async (
  tx: Prisma.TransactionClient,
  params: {
    reportId: string;
    userId: string;
    reportName: string;
    target: DraftMonth;
    transactions: ReportTransactionInput[];
    loaded: LoadedReport;
  }
): Promise<boolean> => {
  const { reportId, userId, reportName, target, transactions, loaded } = params;
  const openReport = { id: reportId, userId, status: { in: OPEN_REPORT_STATUSES } };

  // Report row lock first, see lockReport. approveReport waits for this
  // transaction, or this finds the report approved and stops.
  const { count } = await tx.report.updateMany({ where: openReport, data: { reportName } });
  if (count !== 1) return false;

  const stored = await tx.report.findUniqueOrThrow({
    where: { id: reportId, userId },
    select: REPORT_TOTALS_SELECT,
  });
  const rowsQuery = { where: { userId, date: monthDateRange(target) } };
  const rows = await tx.syncedTransaction.findMany(rowsQuery);
  if (hasLostAllRows(stored, rows.length)) return false;

  const liveRows = rows.filter((row) => !row.userSoftDeleted);
  const submittedById = new Map(
    transactions.filter((t) => t.account_id !== LOCAL_ACCOUNT_ID).map((t) => [t.transaction_id, t])
  );
  const loadedById = new Map(loaded.rows.map((row) => [row.transaction_id, row]));

  const removedIds = selectRemovedSyncedIds(liveRows, submittedById, loadedById);
  if (removedIds.length > 0) {
    await tx.syncedTransaction.updateMany({
      where: { id: { in: removedIds }, userId },
      data: { userSoftDeleted: true },
    });
  }

  // updateMany: a row that a sync deletes right now is skipped, not an error.
  const { updates, corrections } = collectEdits(liveRows, submittedById, loadedById);
  for (const { id, data } of updates) {
    await tx.syncedTransaction.updateMany({ where: { id, userId }, data });
  }

  // Same-merchant rows of this month follow a category the user changed.
  if (corrections.length > 0) await propagateCorrections(userId, corrections, tx);

  const savedRows = await tx.syncedTransaction.findMany(rowsQuery);
  await tx.report.updateMany({
    where: openReport,
    data: { ...computeReportTotals(savedRows), autoMaintainedAt: new Date() },
  });
  return true;
};
