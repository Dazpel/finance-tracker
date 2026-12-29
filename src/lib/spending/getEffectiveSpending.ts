import prisma from '@lib/prisma/prismaClient';
import { ReportStatus, ReportType, type SyncedTransaction, type Transaction } from '@generated/prisma/client';
import { hasLostAllRows } from '@lib/reports/compareTotals';
import { REPORT_TOTALS_SELECT } from '@lib/reports/ownedReports/constants';
import { filterLiveRows } from './filterLive';
import { clampToMonth, datedInMonths, monthKeyOf, monthKeyOfReport, monthKeysInRange } from './months';
import { fromFrozenRow, fromLiveRow } from './toEffective';
import type { DateRange, EffectiveSpending, EffectiveTransaction } from './types';

type HandMadeReport = { id: string; createdAt: Date };

// Hand-made reports may have no month, so all monthly reports are read and split
// here instead of being limited to the range in the query.
const getMonthlyReports = async (userId: string, months: string[]) => {
  const reports = await prisma.report.findMany({
    where: { userId, reportType: ReportType.MONTHLY },
    select: {
      id: true,
      month: true,
      year: true,
      status: true,
      autoMaintainedAt: true,
      createdAt: true,
      ...REPORT_TOTALS_SELECT,
    },
  });

  const approvedIdByMonth = new Map<string, string>();
  // Months whose open auto-maintained report stores a total other than zero, in
  // any category: the app's own test for a report that lost its rows.
  const openMonthsWithTotals = new Set<string>();
  const handMade: HandMadeReport[] = [];
  for (const report of reports) {
    const { id, month, year, autoMaintainedAt, createdAt } = report;
    const isApproved = report.status === ReportStatus.APPROVED;
    if (!autoMaintainedAt) {
      if (isApproved) handMade.push({ id, createdAt });
    } else if (month != null && year != null) {
      const key = monthKeyOfReport({ month, year });
      if (!months.includes(key)) continue;
      if (isApproved) approvedIdByMonth.set(key, id);
      else if (hasLostAllRows(report, 0)) openMonthsWithTotals.add(key);
    }
  }
  return { approvedIdByMonth, openMonthsWithTotals, handMade };
};

// A row of an approved report belongs to that report's month, whatever its own
// date says: the edit page can add rows with any date, or none, and the app's
// report total includes them. Clamping the date into the month keeps answers equal
// to that total, and makes single months add up to the range that spans them.
const getApprovedRows = async (userId: string, approvedIdByMonth: Map<string, string>): Promise<Transaction[]> => {
  if (approvedIdByMonth.size === 0) return [];

  const rows = await prisma.transaction.findMany({
    where: { userId, reportId: { in: [...approvedIdByMonth.values()] } },
  });
  const monthById = new Map([...approvedIdByMonth].map(([month, id]) => [id, month]));
  return rows.map((row) => {
    const month = monthById.get(row.reportId);
    return month ? { ...row, date: clampToMonth(row.date, month) } : row;
  });
};

const getSyncedRows = async (userId: string, months: string[]): Promise<SyncedTransaction[]> =>
  months.length ? prisma.syncedTransaction.findMany({ where: { userId, ...datedInMonths(months) } }) : [];

// The pending→posted dedupe runs on one whole month at a time, like the
// category-transactions route. Consequence: a pending row on the last day of a
// month and its posted row on the 1st both count in a range spanning both months,
// until the sync removes the pending one. This is deliberate, so that the answer
// for a month matches the app's screen for that month.
const toLiveTransactions = async (userId: string, rows: SyncedTransaction[]): Promise<EffectiveTransaction[]> => {
  if (rows.length === 0) return [];

  // A separate query, because a nested select cannot filter the account by user.
  const accounts = await prisma.plaidAccount.findMany({
    where: { userId },
    select: { id: true, institutionName: true },
  });
  const institutions = new Map(accounts.map((account) => [account.id, account.institutionName]));

  const byMonth = Map.groupBy(rows, (row) => monthKeyOf(row.date));
  return [...byMonth.values()]
    .flatMap(filterLiveRows)
    .map((row) => fromLiveRow(row, institutions.get(row.plaidAccountId) ?? null));
};

const getHandMadeRows = async (
  userId: string,
  months: string[],
  reports: HandMadeReport[]
): Promise<Transaction[]> => {
  if (months.length === 0 || reports.length === 0) return [];

  return prisma.transaction.findMany({
    where: { userId, reportId: { in: reports.map(({ id }) => id) }, ...datedInMonths(months) },
  });
};

// Hand-made reports can overlap: a shared transaction is taken from the report
// created last.
const keepNewestCopies = (rows: Transaction[], reports: HandMadeReport[]): Transaction[] => {
  const createdAt = new Map(reports.map((report) => [report.id, report.createdAt.getTime()]));
  const isNewer = (a: Transaction, b: Transaction) => {
    const difference = (createdAt.get(a.reportId) ?? 0) - (createdAt.get(b.reportId) ?? 0);
    return difference === 0 ? a.id > b.id : difference > 0;
  };
  const kept = new Map<string, Transaction>();
  for (const row of rows) {
    const current = kept.get(row.transaction_id);
    if (!current || isNewer(row, current)) kept.set(row.transaction_id, row);
  }
  return [...kept.values()];
};

const monthsOf = (rows: { date: string }[]) => new Set(rows.map((row) => monthKeyOf(row.date)));

const compareDescending = (a: string, b: string) => (a === b ? 0 : a < b ? 1 : -1);

// The transactions the app itself counts for a user between two dates, inclusive.
// Each calendar month has exactly one source, so nothing is counted twice:
//   1. the frozen rows of its approved auto-maintained report;
//   2. otherwise its synced rows, if it has any, even if all of them are excluded;
//   3. otherwise the rows of approved hand-made reports.
// Months are read whole and cut to the range last: the source, and whether a
// pending row has posted, depend on all rows of the month.
//
// A month is incomplete, which never changes its rows, when its bank data
//   - is gone: no synced rows, but its open report still has totals, which the app
//     keeps when a bank connection is removed (see hasLostAllRows);
//   - may be partial: it has synced rows, and also rows of a hand-made report.
export const getEffectiveSpending = async (userId: string, range: DateRange): Promise<EffectiveSpending> => {
  const months = monthKeysInRange(range);
  const { approvedIdByMonth, openMonthsWithTotals, handMade } = await getMonthlyReports(userId, months);
  const openMonths = months.filter((month) => !approvedIdByMonth.has(month));

  const [approvedRows, syncedRows, handMadeRows] = await Promise.all([
    getApprovedRows(userId, approvedIdByMonth),
    getSyncedRows(userId, openMonths),
    getHandMadeRows(userId, openMonths, handMade),
  ]);
  const syncedMonths = monthsOf(syncedRows);
  const handMadeMonths = monthsOf(handMadeRows);
  const incompleteMonths = openMonths.filter((month) =>
    syncedMonths.has(month) ? handMadeMonths.has(month) : openMonthsWithTotals.has(month)
  );

  // Merging two approved reports moves one month's frozen rows into the other
  // report and deletes its own, so that month goes back to its synced rows: a
  // charge already counted in an approved report is not counted again from them,
  // nor from a hand-made report.
  const approvedTransactionIds = new Set(approvedRows.map((row) => row.transaction_id));
  const liveTransactions = (await toLiveTransactions(userId, syncedRows)).filter(
    ({ transactionId }) => !approvedTransactionIds.has(transactionId)
  );
  // Synced months are left out before removing copies: a copy there must not replace one that counts.
  const unsyncedRows = handMadeRows.filter(
    (row) => !syncedMonths.has(monthKeyOf(row.date)) && !approvedTransactionIds.has(row.transaction_id)
  );
  const countedHandMadeRows = keepNewestCopies(unsyncedRows, handMade);

  const transactions = [...approvedRows, ...countedHandMadeRows]
    .map(fromFrozenRow)
    .concat(liveTransactions)
    .filter(({ date }) => date >= range.startDate && date <= range.endDate)
    .sort((a, b) => compareDescending(a.date, b.date) || compareDescending(a.id, b.id));

  return { transactions, incompleteMonths };
};
