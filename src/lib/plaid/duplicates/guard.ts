import type { Transaction } from 'plaid/legacy';
import type { Prisma } from '@generated/prisma/client';
import prisma from '@lib/prisma/prismaClient';
import { GUARD_RULE, GUARDED_INSTITUTIONS, HIDDEN_COPY_NOTE, NOTE_SEPARATOR } from './constants';
import { findLateCopies } from './helpers';
import type { LateCopyFields, LateCopyRun, SavedRow } from './types';

// Every posted row with one of these names, hidden ones included: a copy that is
// already hidden still uses up its first copy.
const findPostedRows = (plaidAccountId: string, names: string[]) =>
  prisma.syncedTransaction.findMany({
    where: { plaidAccountId, pending: false, name: { in: names } },
  });

const withoutHiddenNote = (notes: string | null): string | null =>
  notes?.split(NOTE_SEPARATOR).filter((part) => part !== HIDDEN_COPY_NOTE).join(NOTE_SEPARATOR) || null;

// Decides how the late copies among the transactions Plaid just added are saved: the
// result maps their ids to the fields to create them with.
//
// A first copy removed earlier in this run is replaced by its late copy, which takes over
// what the user did with it. These are matched before anything else and used once: with
// identical purchases, the late copy would otherwise be hidden as a copy of another one,
// and a real purchase would be lost.
//
// All other late copies are hidden. Replacements are skipped here: their own first copy
// is gone, and they would use up the one of an identical purchase. A first copy that leaves in this same page still
// counts: planLateCopyRestore runs right after and shows the late one again.
export const planLateCopies = async (
  plaidAccountId: string,
  added: Transaction[],
  { removedFirstCopies, replacementIds }: LateCopyRun
): Promise<Map<string, LateCopyFields>> => {
  const plan = new Map<string, LateCopyFields>();
  const candidates = added.filter((t) => !t.pending && !t.pending_transaction_id);
  if (candidates.length === 0) return plan;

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

  for (const pair of findLateCopies([...removedFirstCopies.values(), ...fresh], GUARD_RULE)) {
    const original = removedFirstCopies.get(pair.original.transaction_id);
    if (!original) continue;
    removedFirstCopies.delete(original.transaction_id);
    replacementIds.add(pair.lateCopy.transaction_id);
    const { userSoftDeleted, notes, userCategoryOverride, categorySource, userAmountOverride } = original;
    plan.set(pair.lateCopy.transaction_id, {
      userSoftDeleted,
      notes,
      userCategoryOverride,
      categorySource,
      userAmountOverride,
    });
  }

  const unmatched = fresh.filter((row) => !plan.has(row.transaction_id));
  const unmatchedIds = new Set(unmatched.map((row) => row.transaction_id));
  const available = saved.filter((row) => !replacementIds.has(row.transaction_id));
  for (const { lateCopy } of findLateCopies([...available, ...unmatched], GUARD_RULE)) {
    if (!unmatchedIds.has(lateCopy.transaction_id)) continue;
    plan.set(lateCopy.transaction_id, { userSoftDeleted: true, notes: HIDDEN_COPY_NOTE });
  }
  return plan;
};

// Plaid is about to lose the first copy of a purchase: show its hidden late copy again,
// with the edits the user made on the first one. A first copy the user removed stays
// removed, so its late copy stays hidden.
//
// Returns the writes instead of running them. They must commit together with the delete
// of `removeIds`: if only they were saved, the next run would find the first copy still
// there and show the late copy of another identical purchase as well.
//
// Records in `run` which late copies became replacements, and which first copies have no
// late copy yet, for planLateCopies.
//
// Only first copies leaving now and late copies still hidden are paired. With identical
// purchases, a late copy that is already visible would otherwise claim the wrong first
// copy, and a real purchase would stay hidden. It does not matter who hid the late copy:
// a user who removed the extra copy still wants the purchase counted once.
//
// LIMIT: the pair is not stored, it is found again here. If Plaid changed the name,
// amount or date of one copy in between, the late copy stays hidden.
export const planLateCopyRestore = async (
  account: { id: string; institutionName: string },
  removeIds: string[],
  { removedFirstCopies, replacementIds }: LateCopyRun
): Promise<Prisma.PrismaPromise<unknown>[]> => {
  if (!GUARDED_INSTITUTIONS.includes(account.institutionName)) return [];

  const leaving = await prisma.syncedTransaction.findMany({
    where: { plaidAccountId: account.id, pending: false, transaction_id: { in: removeIds } },
  });
  const originals = new Map(
    leaving.filter((row) => row.pending_transaction_id).map((row) => [row.transaction_id, row])
  );
  if (originals.size === 0) return [];

  const rows = await findPostedRows(account.id, [...new Set([...originals.values()].map(({ name }) => name))]);
  const hidden = new Map(
    rows
      .filter(({ userSoftDeleted, transaction_id }) => userSoftDeleted && !removeIds.includes(transaction_id))
      .filter(({ transaction_id }) => !replacementIds.has(transaction_id))
      .map((row) => [row.transaction_id, row])
  );

  const writes: Prisma.PrismaPromise<unknown>[] = [];
  for (const pair of findLateCopies([...originals.values(), ...hidden.values()], GUARD_RULE)) {
    const original = originals.get(pair.original.transaction_id);
    const lateCopy = hidden.get(pair.lateCopy.transaction_id);
    if (!original || !lateCopy) continue;
    originals.delete(original.transaction_id);
    replacementIds.add(lateCopy.transaction_id);
    if (original.userSoftDeleted) continue;

    // The first copy's edits win: it was the visible one, so they are the newest. Only an
    // automatic category gives way to one the user chose. A category and its source
    // belong together, so they come from the same copy.
    const userChoseLate = lateCopy.categorySource === 'user' && original.categorySource !== 'user';
    const categoryFrom = original.userCategoryOverride && !userChoseLate ? original : lateCopy;

    writes.push(
      prisma.syncedTransaction.updateMany({
        where: { id: lateCopy.id, plaidAccountId: account.id },
        data: {
          userSoftDeleted: false,
          notes: original.notes ?? withoutHiddenNote(lateCopy.notes),
          userCategoryOverride: categoryFrom.userCategoryOverride,
          categorySource: categoryFrom.categorySource,
          userAmountOverride: original.userAmountOverride ?? lateCopy.userAmountOverride,
        },
      })
    );
  }
  originals.forEach((row, id) => removedFirstCopies.set(id, row));
  return writes;
};
