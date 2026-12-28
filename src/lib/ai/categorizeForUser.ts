import prisma from "@lib/prisma/prismaClient";
import {
  categorizeBatch,
  type CategorizeExample,
  type CategorizeInput,
  type CategorizeResult,
  FALLBACK_EXAMPLES,
  MIN_USER_EXAMPLES,
  MAX_USER_EXAMPLES,
} from "@lib/ai/categorize";
import {
  buildCorrectionMap,
  type GroundTruthRow,
} from "@lib/ai/correction-lookup";
import { selectBalancedExamples } from "@lib/ai/exampleSelection";
import { isCanonicalCategory, type CanonicalCategory } from "@lib/categories";
import { LOCAL_ACCOUNT_ID } from "utils/constants";

const DEFAULT_MAX_ROWS = 200;
const CHUNK_SIZE = 40;
// Pull a generous slice of ground truth; the map/example builders dedupe and
// cap. Bounded so a heavy corrector doesn't load unbounded rows per run.
const GROUND_TRUTH_LIMIT = 500;
// Per-category example cap — kills majority-label bias toward a dominant class.
const PER_CATEGORY_CAP = 6;
// Skip pre-launch backfill: those reports have already been generated, so
// categorizing them now would burn tokens with no downstream effect.
export const MIN_TRANSACTION_DATE = "2026-04-01";

// Rows written per resolution tier. `fallback` = the model skipped the row and
// it was defaulted to Others (persisted with source 'ai').
export type CategorizeSourceCounts = {
  lookup: number;
  signal: number;
  ai: number;
  fallback: number;
};

export type CategorizeForUserResult = {
  updated: number;
  failed: number;
  pendingCount: number;
  bySource: CategorizeSourceCounts;
};

export const emptySourceCounts = (): CategorizeSourceCounts => ({
  lookup: 0,
  signal: 0,
  ai: 0,
  fallback: 0,
});

// Pulls all uncategorized SyncedTransaction rows for `userId`, runs the AI
// categorization in chunks, and writes back via prisma.syncedTransaction.updateMany.
// DOES NOT call upsertCurrentMonthDraftReport or threshold notifications — callers
// are responsible for follow-on work. This separation lets the mobile sync endpoint
// skip notifications while the cron path keeps them.
export async function categorizeForUser(
  userId: string,
  opts?: { maxRows?: number }
): Promise<CategorizeForUserResult> {
  const maxRows = opts?.maxRows ?? DEFAULT_MAX_ROWS;

  const pending = await prisma.syncedTransaction.findMany({
    where: {
      userId,
      userCategoryOverride: null,
      userSoftDeleted: false,
      date: { gte: MIN_TRANSACTION_DATE },
    },
    orderBy: { createdAt: "asc" },
    take: maxRows,
    select: {
      id: true,
      name: true,
      merchant_name: true,
      category: true,
      amount: true,
    },
  });

  if (pending.length === 0) {
    return { updated: 0, failed: 0, pendingCount: 0, bySource: emptySourceCounts() };
  }

  // Ground truth = actively-chosen categories only: synced rows the user
  // explicitly corrected (categorySource 'user'), plus manually-authored
  // report transactions (account_id = LOCAL_ACCOUNT_ID). Passively-approved
  // AI guesses are deliberately excluded so we never learn from machine error.
  // Synced corrections use updatedAt as recency: it moves when the user
  // re-corrects a row, while createdAt is when Plaid first synced it. It also
  // moves on unrelated writes (notes, Plaid MODIFIED), so it is an
  // approximation of "corrected at" — there is no dedicated column.
  const [syncedCorrections, manualTxns] = await Promise.all([
    prisma.syncedTransaction.findMany({
      where: { userId, categorySource: "user", userSoftDeleted: false },
      orderBy: { updatedAt: "desc" },
      take: GROUND_TRUTH_LIMIT,
      select: {
        merchant_name: true,
        name: true,
        amount: true,
        category: true,
        userCategoryOverride: true,
        updatedAt: true,
      },
    }),
    prisma.transaction.findMany({
      where: { userId, account_id: LOCAL_ACCOUNT_ID },
      orderBy: { createdAt: "desc" },
      take: GROUND_TRUTH_LIMIT,
      select: { name: true, amount: true, category: true, createdAt: true },
    }),
  ]);

  const groundTruth: GroundTruthRow[] = [
    ...syncedCorrections.flatMap((r) =>
      r.userCategoryOverride && isCanonicalCategory(r.userCategoryOverride)
        ? [
            {
              merchantName: r.merchant_name,
              name: r.name,
              amount: r.amount,
              category: r.userCategoryOverride,
              plaidCategory: r.category,
              createdAt: r.updatedAt,
            },
          ]
        : []
    ),
    ...manualTxns.flatMap((r) => {
      const label = r.category[0];
      return label && isCanonicalCategory(label)
        ? [
            {
              merchantName: null,
              name: r.name,
              amount: r.amount,
              category: label,
              createdAt: r.createdAt,
            },
          ]
        : [];
    }),
  ];

  const correctionMap = buildCorrectionMap(groundTruth);

  const userExamples: CategorizeExample[] = groundTruth.map((g) => ({
    name: g.name,
    plaidCategory: g.plaidCategory,
    amount: g.amount,
    category: g.category,
  }));

  const examples = selectBalancedExamples(userExamples, FALLBACK_EXAMPLES, {
    minUser: MIN_USER_EXAMPLES,
    max: MAX_USER_EXAMPLES,
    perCategoryCap: PER_CATEGORY_CAP,
  });

  let totalUpdated = 0;
  let totalFailed = 0;
  const bySource = emptySourceCounts();

  for (let i = 0; i < pending.length; i += CHUNK_SIZE) {
    const chunk = pending.slice(i, i + CHUNK_SIZE);
    const inputs: CategorizeInput[] = chunk.map((r) => ({
      id: r.id,
      name: r.name,
      merchantName: r.merchant_name,
      plaidCategory: r.category,
      amount: r.amount,
    }));

    const { assignments, modelFailure } = await categorizeBatch(inputs, examples, correctionMap);
    // Rows the failed call was asked about stay pending, so a later run retries them.
    const failedIds = new Set(modelFailure?.ids);
    if (modelFailure) {
      console.error(
        `[categorizeForUser] AI batch failed user=${userId} count=${failedIds.size}:`,
        modelFailure.error
      );
      totalFailed += failedIds.size;
    }
    const answered = chunk.filter((r) => !failedIds.has(r.id));

    const missingIds = answered
      .filter((r) => !assignments.has(r.id))
      .map((r) => r.id);
    if (missingIds.length > 0) {
      console.warn(
        `[categorizeForUser] model-skipped rows defaulted to Others user=${userId} count=${missingIds.length} ids=${missingIds.join(",")}`
      );
    }
    const missing = new Set(missingIds);

    // Group by (category, source) so each updateMany persists both the
    // resolved category and its provenance.
    const byCatSource = new Map<
      string,
      {
        category: CanonicalCategory;
        source: CategorizeResult["source"];
        countAs: keyof CategorizeSourceCounts;
        ids: string[];
      }
    >();
    for (const r of answered) {
      // Fallback to "Others"/ai when the model omits an id so the row exits the
      // pending pool and we don't re-spend tokens on it forever.
      const res: CategorizeResult = assignments.get(r.id) ?? {
        category: "Others",
        source: "ai",
      };
      const countAs = missing.has(r.id) ? "fallback" : res.source;
      const k = `${res.category}|${res.source}|${countAs}`;
      const entry = byCatSource.get(k) ?? {
        category: res.category,
        source: res.source,
        countAs,
        ids: [],
      };
      entry.ids.push(r.id);
      byCatSource.set(k, entry);
    }

    for (const { category, source, countAs, ids } of byCatSource.values()) {
      try {
        // The rows were read before the model call. Only fill rows that still
        // have no category: a user correction (or one propagated from it) saved
        // in the meantime must win.
        const { count } = await prisma.syncedTransaction.updateMany({
          where: { id: { in: ids }, userId, userCategoryOverride: null },
          data: { userCategoryOverride: category, categorySource: source },
        });
        totalUpdated += count;
        bySource[countAs] += count;
        if (count < ids.length) {
          // Categorized or removed meanwhile: nothing left to do, not a failure.
          console.log(
            `[categorizeForUser] skipped rows no longer pending user=${userId} count=${ids.length - count}`
          );
        }
      } catch (err) {
        console.error(
          `[categorizeForUser] DB update failed user=${userId} category=${category}:`,
          err
        );
        totalFailed += ids.length;
      }
    }
  }

  return {
    updated: totalUpdated,
    failed: totalFailed,
    pendingCount: pending.length,
    bySource,
  };
}
