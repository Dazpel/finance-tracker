import type { Transaction } from 'plaid/legacy';
import { isTransfer } from '@lib/reports/transfers/isTransfer';
import {
  CHECK_RULE,
  DATE_PADDING_DAYS,
  EXPECTED_SAVE_GAP_DAYS,
  GUARDED_INSTITUTIONS,
  MAX_DATE_SHIFT_DAYS,
  MAX_SYNC_PAUSE_DAYS,
} from './constants';
import type {
  CheckedCopy,
  CheckedPair,
  LateCopyPair,
  LateCopyRule,
  PairVerdict,
  PlaidDetails,
  SavedRow,
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

const saveGapDays = (original: SavedRow, copy: SavedRow) =>
  (copy.createdAt.getTime() - original.createdAt.getTime()) / DAY_MS;

const dateShiftDays = (original: SavedRow, copy: SavedRow) =>
  (Date.parse(copy.date) - Date.parse(original.date)) / DAY_MS;

const isLateCopyOf = (original: SavedRow, copy: SavedRow, rule: LateCopyRule): boolean => {
  if (copy.pending_transaction_id) return false;
  if (rule.requireLinkedOriginal && !original.pending_transaction_id) return false;
  const gap = saveGapDays(original, copy);
  const shift = dateShiftDays(original, copy);
  return (
    gap >= rule.minSaveGapDays && gap <= rule.maxSaveGapDays && shift >= 0 && shift <= MAX_DATE_SHIFT_DAYS
  );
};

// Pure. Pairs each late copy with one original, so two real purchases that were both
// copied give two pairs, not four. The save gap is what tells a copy from a real
// repeat purchase: a real one is saved around the day it was made.
export const findLateCopies = (rows: SavedRow[], rule: LateCopyRule = CHECK_RULE): LateCopyPair[] => {
  const groups = new Map<string, SavedRow[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.plaidAccountId, row.account_id, row.name, row.amount]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const pairs: LateCopyPair[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const used = new Set<string>();

    for (const lateCopy of sorted) {
      const distance = (row: SavedRow) => Math.abs(saveGapDays(row, lateCopy) - EXPECTED_SAVE_GAP_DAYS);
      const [original] = sorted
        .filter((row) => !used.has(row.transaction_id) && isLateCopyOf(row, lateCopy, rule))
        .sort((a, b) => distance(a) - distance(b));
      if (!original) continue;

      used.add(original.transaction_id).add(lateCopy.transaction_id);
      pairs.push({ original, lateCopy });
    }
  }
  return pairs;
};

// Pure. `lastSyncAt` is the last sync before the current one.
export const isGuardActive = (institutionName: string, lastSyncAt: Date | null, now: Date): boolean =>
  GUARDED_INSTITUTIONS.includes(institutionName) &&
  lastSyncAt !== null &&
  now.getTime() - lastSyncAt.getTime() <= MAX_SYNC_PAUSE_DAYS * DAY_MS;

export const isHiddenPair = ({ original, lateCopy }: LateCopyPair): boolean =>
  Boolean(original.userSoftDeleted || lateCopy.userSoftDeleted);

// The same rows that computeReportTotals adds up.
const isInReports = ({ userSoftDeleted, category, categorySource }: SavedRow): boolean =>
  !userSoftDeleted && !isTransfer({ category: category ?? [], categorySource });

export const isCountedTwice = ({ original, lateCopy }: LateCopyPair): boolean =>
  isInReports(original) && isInReports(lateCopy);

const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

// Pure. The dates to ask Plaid for, never past today. `dates` are YYYY-MM-DD and must not be empty.
export const getPaddedRange = (dates: string[], now: Date): { startDate: string; endDate: string } => {
  const sorted = [...dates].sort();
  const today = now.toISOString().slice(0, 10);
  const paddedEnd = shiftDate(sorted[sorted.length - 1], DATE_PADDING_DAYS);
  return {
    startDate: shiftDate(sorted[0], -DATE_PADDING_DAYS),
    endDate: paddedEnd < today ? paddedEnd : today,
  };
};

// Pure. `pairs` must not be empty.
export const getCheckRange = (pairs: LateCopyPair[], now: Date): { startDate: string; endDate: string } =>
  getPaddedRange(pairs.flatMap(({ original, lateCopy }) => [original.date, lateCopy.date]), now);

const getVerdict = (hasOriginal: boolean, hasLateCopy: boolean): PairVerdict => {
  if (hasOriginal && hasLateCopy) return 'both';
  if (hasOriginal) return 'onlyOriginal';
  return hasLateCopy ? 'onlyLateCopy' : 'neither';
};

const toPlaidDetails = (t: Transaction): PlaidDetails => ({
  amount: t.amount,
  currency: t.iso_currency_code ?? t.unofficial_currency_code ?? null,
  date: t.date,
  authorizedDate: t.authorized_date ?? null,
  pending: t.pending,
  pendingTransactionId: t.pending_transaction_id ?? null,
  originalDescription: t.original_description ?? null,
});

const toCheckedCopy = (row: SavedRow, plaidRow: Transaction | undefined): CheckedCopy => ({
  transactionId: row.transaction_id,
  date: row.date,
  savedAt: row.createdAt.toISOString(),
  hidden: Boolean(row.userSoftDeleted),
  plaid: plaidRow ? toPlaidDetails(plaidRow) : null,
});

export const checkPair = (
  { original, lateCopy }: LateCopyPair,
  plaidById: Map<string, Transaction>
): CheckedPair => {
  const plaidOriginal = plaidById.get(original.transaction_id);
  const plaidLateCopy = plaidById.get(lateCopy.transaction_id);
  return {
    accountId: original.account_id,
    name: original.name,
    amount: original.amount,
    original: toCheckedCopy(original, plaidOriginal),
    lateCopy: toCheckedCopy(lateCopy, plaidLateCopy),
    verdict: getVerdict(Boolean(plaidOriginal), Boolean(plaidLateCopy)),
    countedTwice: isCountedTwice({ original, lateCopy }),
  };
};
