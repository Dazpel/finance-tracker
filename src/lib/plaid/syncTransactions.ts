import { plaidClient } from "./client";
import { decryptSecret } from "@lib/crypto/decryptSecret";
import prisma from "@lib/prisma/prismaClient";
import { Prisma, type PlaidAccount, type PlaidCursor } from "@generated/prisma/client";
import type { RemovedTransaction, Transaction } from "plaid/legacy";
import { upsertCurrentMonthDraftReport } from "@lib/reports/draftReport";
import { CARRIED_SELECT } from "./carryover/constants";
import {
  carryoverPatches,
  mergeCarriedIntoCreate,
  rememberPendingRows,
} from "./carryover/helpers";
import type { CarriedFields } from "./carryover/types";
import { removeDetailsOp, replaceDetailOps } from "./details/syncWrites";
import { planLateCopies, planLateCopyRestore } from "./duplicates/guard";
import { isGuardActive } from "./duplicates/helpers";
import type { LateCopyRun } from "./duplicates/types";

const MUTATION_ERROR = "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";
const UPSERT_CHUNK_SIZE = 100;
const MAX_MUTATION_RETRIES = 3;
const PAGE_COUNT = 500;
// A sync can never legitimately run longer than this. Beyond it, we assume the
// previous holder crashed (e.g. Vercel function killed at the 60s cap) and reclaim.
const SYNC_LOCK_STALE_MS = 10 * 60 * 1000;

type SyncResult = {
  added: number;
  modified: number;
  removed: number;
  cursor: string;
  pages: number;
  skipped?: true;
};

const mapTransaction = (
  t: Transaction,
  userId: string,
  plaidAccountId: string
) => ({
  userId,
  plaidAccountId,
  transaction_id: t.transaction_id,
  account_id: t.account_id,
  name: t.name ?? "",
  amount: t.amount,
  date: t.date,
  category: t.category ?? [],
  original_description: t.original_description ?? null,
  merchant_name: t.merchant_name ?? null,
  pending: t.pending ?? false,
  pending_transaction_id: t.pending_transaction_id ?? null,
});

const chunk = <T>(arr: T[], size: number): T[][] => {
  if (arr.length <= size) return arr.length ? [arr] : [];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const isUniqueViolation = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// Returns the acquired row's `acquiredAt` as a release token, or null if the lock
// is held by an active sync. Callers MUST pass the token back to release, so a
// sync that overran the stale window and got reclaimed can't unlock its successor.
const tryAcquireLock = async (plaidAccountId: string): Promise<Date | null> => {
  try {
    const row = await prisma.plaidSyncLock.create({ data: { plaidAccountId } });
    return row.acquiredAt;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
  }

  const existing = await prisma.plaidSyncLock.findUnique({
    where: { plaidAccountId },
  });

  // Lock was released between our failed create and this read — retry once.
  // A P2002 on the retry means another caller beat us; genuinely skip.
  if (!existing) {
    try {
      const row = await prisma.plaidSyncLock.create({ data: { plaidAccountId } });
      return row.acquiredAt;
    } catch (e) {
      if (isUniqueViolation(e)) return null;
      throw e;
    }
  }

  if (Date.now() - existing.acquiredAt.getTime() < SYNC_LOCK_STALE_MS) {
    return null;
  }

  // Stale lock — previous holder likely crashed. Reclaim atomically: only the caller
  // whose deleteMany matches the old row wins; others fail the subsequent create.
  const { count } = await prisma.plaidSyncLock.deleteMany({
    where: { plaidAccountId, acquiredAt: existing.acquiredAt },
  });
  if (count === 0) return null;

  try {
    const row = await prisma.plaidSyncLock.create({ data: { plaidAccountId } });
    return row.acquiredAt;
  } catch (e) {
    if (isUniqueViolation(e)) return null;
    throw e;
  }
};

export const syncTransactionsForAccount = async (
  plaidAccountId: string,
  opts?: { skipDraftRecompute?: boolean }
): Promise<SyncResult> => {
  const account = await prisma.plaidAccount.findUnique({
    where: { id: plaidAccountId },
    include: { cursor: true },
  });

  if (!account) {
    throw new Error(`PlaidAccount ${plaidAccountId} not found`);
  }

  const token = await tryAcquireLock(plaidAccountId);
  if (!token) {
    return {
      added: 0,
      modified: 0,
      removed: 0,
      cursor: account.cursor?.cursor ?? "",
      pages: 0,
      skipped: true,
    };
  }

  try {
    const result = await runSync(account);
    // Skip the per-user draft recompute when this sync touched nothing — duplicate
    // webhooks / retries would otherwise trigger back-to-back full-month scans.
    // Callers running multiple syncs back-to-back (e.g. mobile sync-on-open across
    // every PlaidAccount) can pass `skipDraftRecompute` and run a single recompute
    // themselves after the final sync, avoiding N+1 full-month scans.
    if (
      !opts?.skipDraftRecompute &&
      (result.added || result.modified || result.removed)
    ) {
      try {
        await upsertCurrentMonthDraftReport(account.userId);
      } catch (err) {
        // Draft upsert failure is non-fatal — sync already committed cursor state,
        // and the next sync recomputes from scratch, so transient failures self-heal.
        console.error(
          `Draft report upsert failed for user=${account.userId}:`,
          err
        );
      }
    }
    return result;
  } finally {
    // Release by (plaidAccountId, acquiredAt) so we can never delete a lock that
    // another sync reclaimed from us. deleteMany is a no-op if our row is gone.
    await prisma.plaidSyncLock
      .deleteMany({ where: { plaidAccountId, acquiredAt: token } })
      .catch(() => {});
  }
};

type AccountWithCursor = PlaidAccount & { cursor: PlaidCursor | null };

const runSync = async (account: AccountWithCursor): Promise<SyncResult> => {
  const startingCursor = account.cursor?.cursor ?? "";
  let pageCursor = startingCursor;
  let hasMore = true;
  let mutationRetries = 0;
  let pages = 0;
  const totals = { added: 0, modified: 0, removed: 0 };
  // Run-scoped, not per-page: Plaid may deliver a posted transaction's `added`
  // on a different page than its pending row's `removed`, so intent recorded
  // while processing one page has to still be here for later pages. Survives a
  // mutation retry on purpose — rows deleted on the abandoned attempt cannot be
  // re-read from the DB, so this memory is all that is left of them.
  const carriedByPendingId = new Map<string, CarriedFields>();
  // Some connections send a posted purchase again about 14 days later under a new
  // id and never remove the first one. See ./duplicates.
  const guardActive = isGuardActive(
    account.institutionName,
    account.cursor?.lastSyncAt ?? null,
    new Date()
  );
  // Run-scoped for the same reason as carriedByPendingId: Plaid may remove the first
  // copy on one page and add the late one on a later page.
  const lateCopyRun: LateCopyRun = { removedFirstCopies: new Map(), replacementIds: new Set() };

  while (hasMore) {
    let added: Transaction[];
    let modified: Transaction[];
    let removed: RemovedTransaction[];
    let nextCursor: string;

    try {
      const response = await plaidClient.transactionsSync({
        access_token: decryptSecret(account.accessToken),
        cursor: pageCursor || undefined,
        count: PAGE_COUNT,
        options: { include_original_description: true },
      });
      added = response.data.added;
      modified = response.data.modified;
      removed = response.data.removed;
      nextCursor = response.data.next_cursor;
      hasMore = response.data.has_more;
    } catch (error: unknown) {
      const code = (error as { response?: { data?: { error_code?: string } } })
        ?.response?.data?.error_code;

      if (code === MUTATION_ERROR && mutationRetries < MAX_MUTATION_RETRIES) {
        mutationRetries += 1;
        pageCursor = startingCursor;
        hasMore = true;
        pages = 0;
        totals.added = 0;
        totals.modified = 0;
        totals.removed = 0;
        continue;
      }
      throw error;
    }

    // When a pending txn posts, Plaid sends `added` (new posted row, with pending_transaction_id)
    // and `removed` (old pending row), not necessarily on the same page. Carry user intent
    // over before the removed step deletes the pending row. The carried field set lives in
    // ./carryover — add new user-intent columns there, not here.
    const pendingIds = added
      .map((t) => t.pending_transaction_id)
      .filter((id): id is string => Boolean(id));

    const priorPending = pendingIds.length
      ? await prisma.syncedTransaction.findMany({
          where: {
            plaidAccountId: account.id,
            transaction_id: { in: pendingIds },
          },
          select: CARRIED_SELECT,
        })
      : [];

    rememberPendingRows(carriedByPendingId, priorPending);

    // If the posted row already exists from a prior partial sync, the upsert hits `update`
    // (which omits user-intent fields). Migrate carried values onto the existing posted row
    // so they survive the subsequent `removed` delete of the pending row. Each patch carries
    // a null/default guard so we only fill in missing values — never clobber edits the user
    // already made directly on the posted row.
    const patches = carryoverPatches(added, carriedByPendingId);
    if (patches.length) {
      const ops: Prisma.PrismaPromise<unknown>[] = patches.map((p) =>
        prisma.syncedTransaction.updateMany({
          where: {
            transaction_id: p.transaction_id,
            plaidAccountId: account.id,
            ...p.guard,
          },
          data: p.data,
        })
      );
      await Promise.all(ops);
    }

    // Late copies are saved but hidden, so one can be shown again if Plaid ever
    // removes the first copy. Only the create branch hides: a row that already
    // exists keeps whatever the user chose.
    const lateCopies = guardActive
      ? await planLateCopies(account.id, added, lateCopyRun)
      : undefined;

    // update payload deliberately excludes every user-intent field (see
    // ./carryover/types) so Plaid MODIFIED cannot overwrite user edits.
    const upsertOp = (t: Transaction) => {
      const data = mapTransaction(t, account.userId, account.id);
      const carried = t.pending_transaction_id
        ? carriedByPendingId.get(t.pending_transaction_id)
        : undefined;
      const createData = {
        ...mergeCarriedIntoCreate(data, carried),
        ...lateCopies?.get(t.transaction_id),
      };
      return prisma.syncedTransaction.upsert({
        where: {
          transaction_id_plaidAccountId: {
            transaction_id: t.transaction_id,
            plaidAccountId: account.id,
          },
        },
        create: createData,
        update: data,
      });
    };

    const removeIds = removed
      .map((r) => r.transaction_id)
      .filter((id): id is string => Boolean(id));

    for (const group of chunk([...added, ...modified], UPSERT_CHUNK_SIZE)) {
      // Backlog batches of up to UPSERT_CHUNK_SIZE upserts can exceed Prisma's
      // 5s default interactive-transaction timeout under pooled-connection
      // latency (the sync cron processes exactly these large dormant backlogs).
      // Raise the ceiling so a big first sync commits instead of rolling back.
      await prisma.$transaction(
        [...group.map(upsertOp), ...replaceDetailOps(group, account.userId)],
        { timeout: 20_000, maxWait: 5_000 }
      );
    }

    if (removeIds.length) {
      // Read intent off these rows before they go. If one of them is a pending
      // row whose posted counterpart arrives on a later page, this is the only
      // surviving copy of the user's edits.
      const beingRemoved = await prisma.syncedTransaction.findMany({
        where: {
          plaidAccountId: account.id,
          transaction_id: { in: removeIds },
        },
        select: CARRIED_SELECT,
      });
      rememberPendingRows(carriedByPendingId, beingRemoved);

      // Read before the delete: afterwards the first copy, and the edits on it, are
      // gone. One transaction, so a crash cannot leave a late copy shown while its
      // first copy is still there.
      const restoreWrites = await planLateCopyRestore(account, removeIds, lateCopyRun);
      await prisma.$transaction([
        ...restoreWrites,
        prisma.syncedTransaction.deleteMany({
          where: {
            plaidAccountId: account.id,
            transaction_id: { in: removeIds },
          },
        }),
        removeDetailsOp(account.userId, removeIds),
      ], { timeout: 20_000, maxWait: 5_000 });
    }

    await prisma.plaidCursor.upsert({
      where: { plaidAccountId: account.id },
      create: { plaidAccountId: account.id, cursor: nextCursor },
      update: { cursor: nextCursor, lastSyncAt: new Date() },
    });

    totals.added += added.length;
    totals.modified += modified.length;
    totals.removed += removeIds.length;
    pageCursor = nextCursor;
    pages += 1;
  }

  return { ...totals, cursor: pageCursor, pages };
};
