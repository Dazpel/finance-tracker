# Mobile Review Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Changed after review (2026-12-30):** pending transactions wait until they post, and the save, refresh and tap handling was hardened. Where this plan and the design differ, the design is right.

**Goal:** Let the user confirm or fix the categories the AI guessed in an open month, from mobile, before approving it.

**Architecture:** Pure functions in `src/lib/reports/review/` pick and group a month's unreviewed rows. One new mobile route lists them (GET) and saves an answer (POST) under the existing report lock. The Expo app gets a review screen, plus entry rows on the report and Home screens driven by a new `unreviewedCount`.

**Tech Stack:** Next.js 16, Prisma 7, Zod 4, Vitest · Expo 55, expo-router, TanStack Query 5, NativeWind 4, i18next.

**Spec:** `docs/superpowers/specs/2026-12-30-mobile-review-queue-design.md` (read it first).

**Repos:** backend `finance-tracker`; mobile `finance-tracker-mobile`. Tasks B* are backend, M* are mobile. Both are on branch `feat/review-queue`.

## Global Constraints

- Check library APIs in context7 before using them, and the web for best practices where the plan leaves a choice. Never put project code or personal data in a query.
- Work on branch `feat/review-queue` in both repos.
- **No commits, pushes or stashes.** The owner makes every commit. Each task ends with a checkpoint, not a commit.
- **Never connect to a database or to Plaid.** The local `.env` target changes between staging and production. Do not run `pnpm dev`, `prisma migrate`, `prisma db` or `prisma studio`. Do not read `.env*`.
- Read `src/app/api/mobile/CLAUDE.md` before Tasks B2 and B3. Every handler starts with `requireMobileUser`; every Prisma call has `userId` in `where`.
- Lock order: the Report row first, then transaction rows (see `src/lib/reports/lockReport.ts`).
- No schema change, no migration, no new dependency in either repo.
- Never call `propagateCorrections` from this feature.
- Split by concern: types, constants, functions and schemas in separate files. New backend files use single quotes; 2-space indent.
- Mobile text goes in both `lib/i18n/locales/en.json` and `es.json`. Touch targets are at least 44 points.
- Mobile has no test runner. Its check is `pnpm verify`; device checks are the owner's.

## Review Focus

1. The screen is out of date: the AI or a sync changed a row's category after it was shown. That row is skipped and shown again, never confirmed as something the user did not see. (B2)
2. A pending row and its posted replacement are both in the database. The purchase is listed once. (B1)
3. The request holds ids from another user, another month, or an already reviewed row. They are counted as skipped and nothing is written to them. (B2)
4. The user taps ✓ on several rows quickly. No row reappears because an earlier refresh finished late. (M1)
5. The save fails offline. The row comes back and an error is shown. (M1)

Items 4 and 5 have no automated test because mobile has no runner; they are in the manual checklist at the end.

---

### Task B1: Pick and group unreviewed rows

**Files:**
- Create: `src/lib/reports/review/types.ts`, `selectUnreviewed.ts`, `groupUnreviewed.ts`
- Test: `src/lib/reports/review/selectUnreviewed.test.ts`, `groupUnreviewed.test.ts`

**Interfaces:**
- Consumes: `filterLiveRows` (`@lib/spending/filterLive`), `makeCorrectionKey` (`@lib/ai/correction-lookup`), `resolveCategory` and `resolveAmount` (`@lib/reports/draftReport`), `syncedRow` (`../testing/fixtures`; its defaults are source `ai`, override `Shopping`, amount 10).
- Produces:
  ```ts
  type ReviewGroup = { id: string; merchant: string; category: string; total: number; rows: SyncedTransaction[] };
  selectUnreviewed(monthRows: SyncedTransaction[]): SyncedTransaction[]  // needs ALL rows of the month
  groupUnreviewed(rows: SyncedTransaction[]): ReviewGroup[]
  ```

- [ ] **Step 1: Failing tests for `selectUnreviewed`**
  - keeps `categorySource: 'ai'`;
  - keeps `userCategoryOverride: null, categorySource: null`;
  - drops `user`, `lookup` and `signal`;
  - drops an override with `categorySource: null` (older rows);
  - drops `userSoftDeleted: true`;
  - drops a transfer: `category: ['Transfer', 'Internal Account Transfer']`;
  - for a pending row `tx-1` and a posted row with `pending_transaction_id: 'tx-1'`, returns only the posted row. If the posted row is source `user`, returns nothing.
- [ ] **Step 2: Failing tests for `groupUnreviewed`**
  - two "Amazon" rows, both Shopping, amounts 10 and 20 → one group, `total: 30`, two rows;
  - "Amazon" Shopping and "Amazon" Groceries → two groups;
  - "Amazon" amounts 10 and −10, both Shopping → two groups (money out and money in);
  - two "Venmo" rows with the same category → two groups, and each `id` is the row's id;
  - `userAmountOverride` is used in `total`; 0.1 + 0.2 gives `0.3`;
  - groups are ordered by `Math.abs(total)` descending, then merchant; rows inside a group by date descending, then id descending;
  - `merchant` is the trimmed `merchant_name`, or `name` when that is empty;
  - `category` is the resolved category when the row has no override.
- [ ] **Step 3:** Run `pnpm vitest run src/lib/reports/review`. Expected: FAIL, modules not found.
- [ ] **Step 4: Implement both.** `selectUnreviewed` runs `filterLiveRows` before checking the source, so replaced pending rows are detected. A group's `id` is `${makeCorrectionKey(row)}|${category}`, or `row.id` when the key is null.
- [ ] **Step 5:** Run the same command (expected: PASS), then `pnpm typecheck`.

### Task B2: Load, count and save

**Files:**
- Create: `src/lib/reports/review/findReviewReport.ts`, `loadReviewQueue.ts`, `countUnreviewed.ts`, `saveReview.ts`; extend `types.ts`
- Test: `src/lib/reports/review/reviewQueue.test.ts`, `saveReview.test.ts`

**Interfaces:**
- Consumes: B1; `lockReport`; `OPEN_REPORT_STATUSES`; `monthDateRange`; `monthKeyOfReport` (`@lib/spending/months`).
- Produces:
  ```ts
  type ReviewFailure = { ok: false; reason: 'NOT_FOUND' | 'APPROVED' };
  findReviewReport(userId: string, reportId: string): Promise<{ ok: true; month: number; year: number } | ReviewFailure>
  loadReviewQueue(userId: string, reportId: string):
    Promise<{ ok: true; monthKey: string; unreviewedCount: number; groups: ReviewGroup[] } | ReviewFailure>
  countUnreviewed(report: Report): Promise<number>
  saveReview(params: { userId: string; reportId: string; ids: string[]; shownCategory: CanonicalCategory; category: CanonicalCategory }):
    Promise<{ ok: true; updated: number; skipped: number } | ReviewFailure>
  ```

Use `createFakePrisma` with the `vi.mock` setup from `src/lib/reports/approveReport.test.ts`.

- [ ] **Step 1: Failing tests for loading and counting**
  - a `PENDING_APPROVAL` and a `DRAFT` report both load; `monthKey` is `'2025-11'`; `unreviewedCount` counts rows, not groups;
  - `NOT_FOUND` for: another user's report, an unknown id, `reportType: 'ANNUAL'`, `autoMaintainedAt: null`, a null month;
  - an `APPROVED` report gives `APPROVED`;
  - another user's rows and rows dated `2025-12-01` are not listed;
  - `countUnreviewed` gives 0 for approved, annual and hand-made reports without reading `syncedTransaction` (check `fake.calls()`), and otherwise equals the queue's count.
- [ ] **Step 2: Failing tests for `saveReview`**
  - confirming sets `userCategoryOverride: 'Shopping', categorySource: 'user'` and returns `{ ok: true, updated: 1, skipped: 0 }`;
  - changing to `Groceries` writes `Groceries`;
  - a row with no override is saved when `shownCategory` equals its resolved category;
  - `shownCategory: 'Car'` for a Shopping row → `updated: 0, skipped: 1`, row unchanged;
  - ids from another user, another month, a hidden row and a `lookup` row → all skipped and unchanged;
  - duplicate ids count once;
  - another Amazon row in the month that was not in `ids` is unchanged;
  - after `BEGIN`, the calls are `report.updateMany`, `syncedTransaction.findMany`, `syncedTransaction.updateMany`;
  - approval lands in `fake.onBeforeTransaction` → `APPROVED`, and no row changes.
- [ ] **Step 3:** Run `pnpm vitest run src/lib/reports/review`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement.** `findReviewReport` filters on `id`, `userId`, `MONTHLY` and `autoMaintainedAt: { not: null }`. In `saveReview`:
  1. call `findReviewReport`, then open a transaction and call `lockReport` with `OPEN_REPORT_STATUSES`; `false` means `APPROVED`;
  2. read **all** the month's rows and run `selectUnreviewed`, then keep those in `ids` whose `resolveCategory` equals `shownCategory`;
  3. `updateMany` those ids with `userId` in `where`, or skip the write when there are none.
- [ ] **Step 5:** Run the same command (expected: PASS), then `pnpm typecheck`.

### Task B3: Route and counts in report responses

**Files:**
- Create: `src/app/api/mobile/reports/[id]/review/route.ts`, `_utils/schemas.ts`, `_utils/serializeGroup.ts` and `route.test.ts` in that folder
- Modify: `src/lib/reports/buildMobileReportResponse.ts`, `src/app/api/mobile/reports/[id]/route.ts`, `src/app/api/mobile/reports/by-month/[monthKey]/route.ts`, `src/app/api/mobile/current-month-report/route.ts`, `docs/agent-map.md`
- Test: `src/app/api/mobile/reports/unreviewedCount.test.ts`

**Interfaces:**
- Consumes: B2; `serializeTransaction` (`@api/mobile/category-transactions/_utils/serialize`); `UuidSchema`, `isUuid`; `CANONICAL_CATEGORIES`; `REPORT_APPROVED`; `upsertCurrentMonthDraftReport`; `checkThresholdsAndNotify`.
- Produces, inside the usual `{ success, response }`:
  ```ts
  // GET /api/mobile/reports/[id]/review
  { reportId: string; monthKey: string; unreviewedCount: number;
    groups: { id: string; merchant: string; category: string; total: number;
              transactions: SerializedCategoryTransactionSynced[] }[] }
  // POST, body { ids: string[]; shownCategory: string; category: string }
  { updated: number; skipped: number }
  // Added to the report detail, by-month and current-month responses
  unreviewedCount: number
  ```
  `buildMobileReportResponse(report, thresholds, unreviewedCount: number)`.

- [ ] **Step 1: Failing route tests.** Mock auth, `upsertCurrentMonthDraftReport` and `checkThresholdsAndNotify` as `src/app/api/mobile/transactions/patchRoutes.test.ts` does, but keep the other exports of `draftReport` (`importOriginal`). Fixture ids are not UUIDs, so override them.
  - auth failure returns that response and makes no query, for GET and POST;
  - a malformed report id → 400 `Invalid id`;
  - `NOT_FOUND` → 404 `Not found`; `APPROVED` → 409 with `code: 'REPORT_APPROVED'` and error `The report for this month is already approved`;
  - POST → 400 for invalid JSON, 0 ids, 201 ids, a non-UUID id, and an unknown category;
  - GET returns the shape above;
  - a confirmation calls neither `upsertCurrentMonthDraftReport` nor `checkThresholdsAndNotify`;
  - a change that updated rows calls both once with `'user-1'`; a change with `updated: 0` calls neither;
  - if `upsertCurrentMonthDraftReport` throws after a change, the response is still 200, because the answer is saved.
- [ ] **Step 2: Failing tests for the count:** each of the three existing GET routes returns `unreviewedCount: 2` for an open month with two AI rows; current-month returns 0 when `report` is null.
- [ ] **Step 3:** Run `pnpm vitest run src/app/api/mobile/reports`. Expected: FAIL.
- [ ] **Step 4: Implement.** Follow the error handling of `transactions/synced/[id]/route.ts`; log unexpected errors with the prefix `[/api/mobile/reports/[id]/review]` and return 500. In the existing routes, call `countUnreviewed(report)` only after the report is found.
- [ ] **Step 5:** Add a "Change the review queue" entry to `docs/agent-map.md` pointing to `src/lib/reports/review/` and the route.
- [ ] **Step 6:** Run `pnpm vitest run src/lib/reports src/app/api/mobile`, `pnpm typecheck` and `pnpm lint`. Expected: PASS, no new lint warnings. Go through the checklist in `src/app/api/mobile/CLAUDE.md` and report each item.

**Checkpoint:** the owner can commit and deploy the backend. Current app versions ignore the new field.

### Task M1: Mobile data layer and strings

**Files (mobile):**
- Create: `lib/review.ts`, `hooks/useReviewQueue.ts`, `hooks/useReviewMutation.ts`
- Modify: `types/index.ts`, `services/api.ts`, `lib/routes.ts`, `hooks/useEditTransactionMutation.ts`, `hooks/useAppOpenSync.ts`, `lib/i18n/locales/en.json`, `lib/i18n/locales/es.json`

**Interfaces:**
- Consumes: the B3 routes.
- Produces:
  ```ts
  // types/index.ts
  interface ReviewGroup { id: string; merchant: string; category: string; total: number; transactions: CategoryTransactionSynced[] }
  interface ReviewQueueResponse { reportId: string; monthKey: string; unreviewedCount: number; groups: ReviewGroup[] }
  interface ReviewAnswer { ids: string[]; shownCategory: string; category: string }
  // ReportDetailResponse and CurrentMonthResponse gain: unreviewedCount?: number   (missing = 0, older server)

  // services/api.ts
  fetchReviewQueue(reportId: string): Promise<ReviewQueueResponse>
  postReviewAnswer(reportId: string, answer: ReviewAnswer): Promise<{ updated: number; skipped: number }>

  // lib/routes.ts
  APP_ROUTES.REVIEW = "/review/[reportId]"; getReviewRoute(reportId: string): Href

  // lib/review.ts (pure)
  removeTransactions(groups: ReviewGroup[], ids: ReadonlySet<string>): ReviewGroup[]  // recomputes total, drops empty groups
  countTransactions(groups: ReviewGroup[]): number

  // hooks
  useReviewQueue(reportId: string | undefined)   // key ["reviewQueue", email, reportId]
  useReviewMutation(reportId: string): {
    save: (answer: ReviewAnswer) => void;
    hiddenIds: ReadonlySet<string>;               // being saved now
    notice: "saveFailed" | "changed" | null;
    isReportApproved: boolean;
  }
  ```

- [ ] **Step 1:** Add the types, API functions, route helper and `lib/review.ts`.
- [ ] **Step 2: `useReviewQueue`.** Do not retry `REPORT_APPROVED` or a 404; otherwise at most 2 retries, as in `useTransactionDetails`.
- [ ] **Step 3: `useReviewMutation`.** Put the callbacks on `useMutation` itself, not on `mutate`, so they run for every overlapping save.
  - `mutationKey`: `["reviewAnswer", email, reportId]`.
  - `onMutate`: clear `notice`, add the ids to `hiddenIds`, then `await cancelQueries` on the queue key.
  - `onSuccess`: `await cancelQueries` on the queue key, then remove the ids from the cached queue with `removeTransactions` and update its `unreviewedCount`. Do nothing when the cache is empty: sign-out may have cleared it (see `restoreQueryData`). Cancelling first stops an older refresh from bringing rows back. If `skipped > 0`, set `notice` to `"changed"`.
  - `onError`: with `REPORT_APPROVED`, set `isReportApproved`; otherwise set `notice` to `"saveFailed"`.
  - `onSettled`: remove the ids from `hiddenIds`. Then, only when `queryClient.isMutating({ mutationKey }) === 1` (this is the last save in flight), invalidate `["reviewQueue", email]`, `["reports"]`, `["currentMonthReport", email]`, `["categoryTransactions", email]`, `["syncedTransactions", email]` and `["transactionDetails", email]`.
  This follows TanStack's guidance for overlapping optimistic updates: https://tkdodo.eu/blog/concurrent-optimistic-updates-in-react-query
- [ ] **Step 4:** Invalidate `["reviewQueue", email]` in `useEditTransactionMutation` (both `onSettled` paths, synced rows only on the normal path) and in `useAppOpenSync` next to its existing calls.
- [ ] **Step 5: Add a `review` block to both locale files:**

  | Key | en | es |
  |---|---|---|
  | `banner_one` | {{count}} guessed category to check | {{count}} categoría sugerida por revisar |
  | `banner_other` | {{count}} guessed categories to check | {{count}} categorías sugeridas por revisar |
  | `title` | Review {{month}} | Revisar {{month}} |
  | `titleFallback` | Review | Revisar |
  | `left_one` | {{count}} left | Queda {{count}} |
  | `left_other` | {{count}} left | Quedan {{count}} |
  | `loading` | Loading guesses... | Cargando sugerencias... |
  | `errorTitle` | Something went wrong | Algo salió mal |
  | `errorBody` | Unable to load the review list. | No se pudo cargar la lista de revisión. |
  | `emptyTitle` | All checked | Todo revisado |
  | `emptyBody` | Every guessed category in this month has been checked. | Ya revisaste todas las categorías sugeridas de este mes. |
  | `backToReport` | Back to report | Volver al informe |
  | `saveFailed` | Couldn't save. Please try again. | No se pudo guardar. Inténtalo de nuevo. |
  | `changed` | Some transactions changed since you opened this list. Check them again. | Algunas transacciones cambiaron desde que abriste esta lista. Revísalas de nuevo. |
  | `confirmA11y` | Confirm {{category}} for {{merchant}} | Confirmar {{category}} para {{merchant}} |
  | `changeA11y` | Change category for {{merchant}}, now {{category}} | Cambiar la categoría de {{merchant}}, ahora {{category}} |
  | `expandA11y` | Show transactions from {{merchant}} | Mostrar transacciones de {{merchant}} |
  | `collapseA11y` | Hide transactions from {{merchant}} | Ocultar transacciones de {{merchant}} |
  | `uncheckedWarning_one` | {{count}} guessed category hasn't been checked. | {{count}} categoría sugerida no se ha revisado. |
  | `uncheckedWarning_other` | {{count}} guessed categories haven't been checked. | {{count}} categorías sugeridas no se han revisado. |

- [ ] **Step 6:** Run `pnpm verify`. Expected: PASS.

### Task M2: Review screen

**Files (mobile):**
- Create: `app/(app)/review/[reportId].tsx`, `components/review/ReviewGroupRow.tsx`, `components/review/ReviewAnswerControls.tsx`, `components/review/ReviewEmpty.tsx`

**Interfaces:**
- Consumes: M1; `CategoryPickerSheet`; `TransactionInlineError`; `getCategoryLabel`; `getCategoryInfo`; `categoryNameToReportKey`; `formatSignedAmount` (`lib/transactionDetails`); `formatCalendarDate` and `getDateLocale` (`lib/dateFormat`); `getTransactionDetailsRoute`.
- Produces:
  ```ts
  <ReviewGroupRow group={ReviewGroup} onAnswer={(answer: ReviewAnswer) => void} onOpenDetails={(tx: CategoryTransactionSynced) => void} />
  <ReviewAnswerControls merchant={string} category={string} onAnswer={(category: string) => void} />  // chip, picker and ✓
  <ReviewEmpty onBack={() => void} />
  ```

- [ ] **Step 1: `ReviewAnswerControls`.** The chip shows the category's icon, translated name and ▾, and opens the picker. ✓ calls `onAnswer(category)`. The picker calls `onAnswer` with the picked category, including the same one. Both controls are at least 44 points high and use `changeA11y` and `confirmA11y` with the translated category name.
- [ ] **Step 2: `ReviewGroupRow`.** Merchant and signed total on the first line. The second line shows the date for one transaction, or `report.txnsCount` and a chevron for several. A pending transaction shows the pending pill from `TransactionItem`.
  - One transaction: tapping the text area calls `onOpenDetails`.
  - Several: tapping it expands the group, with `accessibilityState={{ expanded }}` and `expandA11y` or `collapseA11y`. The text area and the controls are sibling Pressables, never nested, so TalkBack can focus each one. Each transaction then shows its date, amount and its own `ReviewAnswerControls`, which sends only that id.
  - The group's controls send every id in the group.
  - `shownCategory` is always `group.category`.
- [ ] **Step 3: Screen.** Copy the header, loading and error layouts from `app/(app)/report/[id].tsx`. Show `removeTransactions(data.groups, hiddenIds)` in a `FlatList` keyed by `group.id`; the subtitle uses `countTransactions` on the same list. The title's month comes from `monthKey` through `formatCalendarDate` in the app's language, and is `titleFallback` until loaded. Show `notice` with `TransactionInlineError` above the list. Add pull to refresh.
- [ ] **Step 4: States.** An empty list shows `ReviewEmpty`, but not while `hiddenIds` has entries, so a failed last save does not flash "All checked". When `isReportApproved` is true, or the query fails with `REPORT_APPROVED`, show the existing `transaction.reportApprovedTitle` alert once and go back. Use `transaction.reportApprovedBody` for a failed save and no body for a failed load.
- [ ] **Step 5:** Run `pnpm verify`. Expected: PASS. Say plainly that nothing was run on a device.

### Task M3: Entry points and approval

**Files (mobile):**
- Create: `components/review/ReviewBanner.tsx`
- Modify: `app/(app)/report/[id].tsx`, `app/(app)/(tabs)/index.tsx`, `docs/agent-map.md`

**Interfaces:**
- Consumes: M1.
- Produces: `<ReviewBanner count={number} onPress={() => void} />`, which renders nothing when `count` is 0.

- [ ] **Step 1: `ReviewBanner`.** Copy the markup of `PendingBanner` in `app/(app)/(tabs)/reports.tsx`, using `review.banner`, without the horizontal margin (the caller sets spacing), with `accessibilityRole="button"` and a 44-point minimum height.
- [ ] **Step 2: Report screen.** Show it above the categories heading when the report is not annual or approved, with `data.unreviewedCount ?? 0`. It opens `getReviewRoute(report.id)`.
- [ ] **Step 3: Home.** Show it below the summary card, opening the review for `data.report.id`.
- [ ] **Step 4: Approve dialog.** When the count is above 0, the body is `approveAlertBody`, a blank line, then `review.uncheckedWarning`. The buttons do not change.
- [ ] **Step 5:** Add a "Change the review queue" entry to the mobile `docs/agent-map.md`. Run `pnpm verify`. Expected: PASS.

---

## Final check

- [ ] Review both working trees against the spec.
- [ ] Backend: `pnpm verify`. Mobile: `pnpm verify`.
- [ ] Report the changed files, the checks run, and that nothing was tested on a device or a real database.

**Manual checks for the owner**, on Android against a deployed test backend:

- [ ] Banner counts match on Home and the report, and the banner disappears at zero.
- [ ] Confirm a group, change a group, and change one item inside a group; the rest stay.
- [ ] Tap ✓ on five rows quickly; none come back.
- [ ] Turn on airplane mode and tap ✓; the row returns with an error.
- [ ] Changing a category updates the report totals; confirming does not.
- [ ] The approve dialog mentions unchecked categories and still approves.
- [ ] English and Spanish, light and dark, large system font.

**Rollout:** deploy the backend, then ship the mobile update. December 2026 becomes approvable on 8 January 2027 (UTC).
