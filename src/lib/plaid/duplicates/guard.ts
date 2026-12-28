import type { Transaction } from 'plaid/legacy';
import prisma from '@lib/prisma/prismaClient';
import { GUARD_RULE, GUARDED_INSTITUTIONS, HIDDEN_COPY_NOTE, NOTE_SEPARATOR } from './constants';
import { findLateCopies } from './helpers';
import type { SavedRow } from './types';

// Every posted row with one of these names, hidden ones included: a copy that is
// already hidden still uses up its first copy.
const findPostedRows = (plaidAccountId: string, names: string[]) =>
  prisma.syncedTransaction.findMany({
    where: { plaidAccountId, pending: false, name: { in: names } },
  });

// Which of the transactions Plaid just added are late copies of a purchase we already
// have? A first copy that leaves in this same page still counts: restoreLateCopies runs
// right after and shows the late one with the user's edits.
export const findLateCopyIds = async (
  plaidAccountId: string,
  added: Transaction[]
): Promise<Set<string>> => {
  const candidates = added.filter((t) => !t.pending && !t.pending_transaction_id);
  if (candidates.length === 0) return new Set();

  const saved = await findPostedRows(plaidAccountId, [...new Set(candidates.map((t) => t.name ?? ''))]);
  const savedIds = new Set(saved.map((row) => row.transaction_id));
  const now = new Date();
  const fresh: SavedRow[] = candidates
    .filter((t) => !savedIds.has(t.transaction_id))
    .map((t) => ({
      plaidAccountId,
      account_id: t.account_id,
      transaction_id: t.transaction_id,
      pending_transaction_id: null,
      name: t.name ?? '',
      amount: t.amount,
      date: t.date,
      createdAt: now,
    }));
  const freshIds = new Set(fresh.map((row) => row.transaction_id));

  return new Set(
    findLateCopies([...saved, ...fresh], GUARD_RULE)
      .map(({ lateCopy }) => lateCopy.transaction_id)
      .filter((id) => freshIds.has(id))
  );
};

const withoutHiddenNote = (notes: string | null): string | null =>
  notes?.split(NOTE_SEPARATOR).filter((part) => part !== HIDDEN_COPY_NOTE).join(NOTE_SEPARATOR) || null;

// Plaid is about to lose the first copy of a purchase: show its hidden late copy again,
// with the edits the user made on the first one. A first copy the user removed stays
// removed, so its late copy stays hidden.
//
// Only first copies leaving now and late copies still hidden are paired. With identical
// purchases, a late copy that is already visible would otherwise claim the wrong first
// copy, and a real purchase would stay hidden.
//
// LIMIT: the pair is not stored, it is found again here. If Plaid changed the name,
// amount or date of one copy in between, the late copy stays hidden.
export const restoreLateCopies = async (
  account: { id: string; institutionName: string },
  removeIds: string[]
): Promise<void> => {
  if (!GUARDED_INSTITUTIONS.includes(account.institutionName)) return;

  const removedRows = await prisma.syncedTransaction.findMany({
    where: { plaidAccountId: account.id, pending: false, transaction_id: { in: removeIds } },
    select: { name: true },
  });
  if (removedRows.length === 0) return;

  const rows = await findPostedRows(account.id, [...new Set(removedRows.map(({ name }) => name))]);
  const byId = new Map(rows.map((row) => [row.transaction_id, row]));

  const candidates = rows.filter((row) =>
    removeIds.includes(row.transaction_id) ? row.pending_transaction_id : row.userSoftDeleted
  );

  for (const pair of findLateCopies(candidates, GUARD_RULE)) {
    const original = byId.get(pair.original.transaction_id);
    const lateCopy = byId.get(pair.lateCopy.transaction_id);
    if (!original || !lateCopy || original.userSoftDeleted) continue;
    if (!removeIds.includes(original.transaction_id)) continue;

    // The category and its source belong together, so they come from the same copy.
    const categoryFrom = original.userCategoryOverride ? original : lateCopy;

    await prisma.syncedTransaction.updateMany({
      where: { id: lateCopy.id, plaidAccountId: account.id },
      data: {
        userSoftDeleted: false,
        notes: original.notes ?? withoutHiddenNote(lateCopy.notes),
        userCategoryOverride: categoryFrom.userCategoryOverride,
        categorySource: categoryFrom.categorySource,
        userAmountOverride: original.userAmountOverride ?? lateCopy.userAmountOverride,
      },
    });
  }
};
