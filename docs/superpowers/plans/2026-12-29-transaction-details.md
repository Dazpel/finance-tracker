# Transaction Details Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store every field Plaid sends per transaction (plus the whole object) in a side table, refill old rows, expose one transaction's details to mobile, and show them on a read-only screen.

**Architecture:** A `PlaidTransactionDetail` table keyed by `(userId, Plaid transaction_id)`, shared by synced rows and report rows, written by the sync in bulk inside each chunk's database transaction. A session-authenticated refill fills rows that have no detail yet from `/transactions/get`. A new mobile GET route returns the details plus a merchant summary. The Expo app gets a pushed details screen fed by that route.

**Tech Stack:** Next.js 16, Prisma 7.10.1 + Postgres, `plaid` 53 (`plaid/legacy`), Zod 4, Vitest 5 · Expo 55, expo-router, TanStack Query 5, NativeWind 4, i18next.

**Spec:** `docs/superpowers/specs/2026-12-29-transaction-details-design.md` (read it; section 5 is the screen).

**Repos:** backend `/Users/alexandervictoria/Desktop/github-projects/finance-tracker` (branch `feat/new-enhacements`); mobile `/Users/alexandervictoria/Desktop/github-projects/finance-tracker-mobile` (branch `feat/transactions-update`). Tasks B* are backend, M* are mobile.

## Global Constraints

- **No commits, no branch changes, no stash.** The owner makes every commit. Leave work in the working tree.
- **Never connect to a database or to Plaid.** The local `.env` points at production. Forbidden: `prisma migrate dev|deploy|reset|diff`, `prisma db *`, `prisma studio`, `pnpm dev`, any script that opens a DB or Plaid connection. Allowed: `npx prisma generate`, `pnpm typecheck`, `pnpm lint`, `pnpm vitest run <path>`. Do not read or print `.env*`.
- Migration SQL is hand-written; the owner applies it, before the backend deploy.
- Every mobile route starts with `requireMobileUser`; every Prisma call in it has `userId: auth.user.id` in `where`. Read `src/app/api/mobile/CLAUDE.md` first.
- New `public` table: `ENABLE ROW LEVEL SECURITY`, no policies, no grants.
- Never write to `SyncedTransaction`, `Transaction` or `PlaidCursor` from the refill. Never change how `category`, `amount`, `date`, `name` are mapped.
- `raw` is never returned by any route.
- No new dependencies in either repo.
- File organisation: split by concern (`types.ts` / `constants.ts` / functions / `schemas.ts`), one folder per component, page-private helpers in `_utils/`. Reuse existing helpers named in each task; do not copy them.
- Style: follow the file you are in; new backend files use single quotes; 2-space indent; functions under ~50 lines.
- Mobile strings go in both `lib/i18n/locales/en.json` and `es.json`. Mobile check is `pnpm verify`; it has no test runner, so no mobile tests are written.
- Keep it small: no abstractions beyond what the tasks name.

## Review Focus

1. Plaid sends `location` with every key null, or `counterparties: []` → stored as SQL null / empty, and the screen shows no "Merchant location" / "Paid via". (B1 mapper test, M1 helper.)
2. A `modified` transaction arrives for a row that has no detail row yet (every row that exists today) → the sync creates it and does not fail. (B1 sync-args test.)
3. The refill is run twice, or a sync runs between dry run and refill → no error, no duplicate, rows that already have detail are left alone. (B2 test.)
4. The details route is called with another user's `transaction_id`, a hand-added row's random UUID, or the pending id of a row that has since posted → 404, 404, and the posted row's details. (B3 tests.)
5. The merchant has neither entity id nor name, or the only matching rows are refunds, or there is one payment → summary is null, null, and `count: 1`. (B3 tests.)

---

### Task B1: Detail table, mapping function, sync writes

Superseded during execution (see the spec, sections 1 and 2, and the ledger): the model is
`PlaidTransactionDetail`, unique on `(userId, transaction_id)`, with no relation to `SyncedTransaction`.
`src/lib/plaid/details/` exports `mapTransactionDetail(t)`, `TransactionDetailFields`,
`replaceDetailOps(transactions, userId)` and `removeDetailsOp(userId, removedIds, keepIds)`.

### Task B2: Refill with dry run, and detail cleanup

**Files:**
- Create: `src/lib/plaid/details/refill.ts`, `refill.test.ts`, `fillCounts.ts`, `fillCounts.test.ts`, `cleanup.ts`, `cleanup.test.ts`; extend `src/lib/plaid/details/types.ts`
- Create: `src/app/api/plaid/refillDetails/route.ts`, `route.test.ts`
- Create: `src/app/plaid-status/RefillDetails.tsx`; modify `src/app/plaid-status/_utils/api.ts`, `_utils/constants.ts`, `PlaidStatusPage.tsx`
- Modify: `src/app/api/mobile/plaid/connections/[id]/route.ts` (connection removal), `src/app/accounts/actions.ts` (connection removal, around line 109), `src/lib/prisma/prismaFunctions.ts` (report delete, around line 345). Not `src/lib/reports/saveApprovedReport.ts`: it deletes and recreates the same rows.

**Interfaces:**
- Consumes: `mapTransactionDetail`, `TransactionDetailFields`, `removeDetailsOp` (B1); `fetchPlaidTransactions(accessToken, startDate, endDate)` from `@lib/plaid/duplicates/fetchPlaidTransactions` (import it; do not copy or move it).
- Produces:
  ```ts
  type FillField = 'logo' | 'website' | 'location' | 'coordinates' | 'clockTime' | 'paymentChannel' | 'counterparties' | 'detailedCategory';
  type RefillResult = {
    dryRun: boolean;
    syncedCandidates: number;      // this connection's synced rows with no detail
    reportCandidates: number;      // the user's report rows with no detail (distinct ids, not already counted as synced)
    plaidReturned: number;
    syncedMatched: number; reportMatched: number;
    written: number;               // 0 on a dry run
    filled: Record<FillField, number>;   // over the matched rows
  };
  countFilled(details: TransactionDetailFields[]): Record<FillField, number>   // pure
  refillDetailsForAccount(account: { id: string; userId: string; accessToken: string }, opts: { dryRun: boolean }): Promise<RefillResult>
  deleteUnreferencedDetails(userId: string, transactionIds: string[]): Promise<void>   // deletes the user's detail rows for those ids that no SyncedTransaction and no Transaction row of that user still has; call AFTER the rows were deleted
  ```
  `POST /api/plaid/refillDetails` body `{ plaidAccountId: uuid, dryRun: boolean }` → `{ success: true, result: RefillResult }`.

- [ ] **Step 1: Failing tests for `countFilled`:** `clockTime` counts a row only when `datetime` or `authorized_datetime` has a time other than `00:00:00` UTC; `coordinates` needs both `lat` and `lon`; `location` needs any non-null key; `counterparties` needs a non-empty array. `Prisma.DbNull` values count as empty.
- [ ] **Step 2: Failing tests for `refillDetailsForAccount`** (mock `@lib/prisma/prismaClient`, `@lib/plaid`, `@lib/crypto/decryptSecret` the way `src/app/api/plaid/duplicateCheck/route.test.ts` does):
  - synced candidates are read with `where: { plaidAccountId, userId }` and a `select`; report candidates with `where: { userId }` and a `select`; existing detail ids with `where: { userId }`; ids that already have a detail are not candidates;
  - Plaid is asked for the min..max `date` across the candidates;
  - `dryRun: true` → no write call at all; counts are computed over what would be written;
  - `dryRun: false` → `plaidTransactionDetail.createMany` with `skipDuplicates: true`, one row per matched Plaid transaction, each carrying `userId`; no `update`/`upsert`/`delete` on any model, and `syncedTransaction`, `transaction` and `plaidCursor` are never written;
  - a Plaid transaction that matches only a report row is written and counted in `reportMatched`, not `syncedMatched`;
  - no candidates → all zeros, Plaid not called;
  - second run with everything filled → `written: 0`, both candidate counts 0.
- [ ] **Step 3: Implement** `fillCounts.ts`, `refill.ts`. Write in chunks of 500.
- [ ] **Step 4: Cleanup.** Failing tests then implementation for `deleteUnreferencedDetails` in `cleanup.ts`: empty list → no query; reads which of the ids a `SyncedTransaction` (`where: { userId, transaction_id: { in } }`) or a `Transaction` (same `where`) still has, and deletes the rest through `removeDetailsOp`; every query carries `userId`. At each of the three sites: read the affected `transaction_id`s **before** the existing delete (the cascade removes them), leave the existing delete exactly as it is, then call `deleteUnreferencedDetails` after it. A failure in the cleanup must not fail the user's action: catch, log with the site's existing logging style, continue. Keep each site's change to a few lines; if a site is tangled, report it instead of restructuring.
- [ ] **Step 5: Route,** modelled line for line on `src/app/api/plaid/syncNow/route.ts` (session auth via `getAuthorizedSessionUser`, `isUuid`, `findFirst({ where: { id, userId: user.id } })`, `maxDuration = 60`, Plaid `error_code` passthrough). Reject a non-boolean `dryRun` with 400. Route tests: 401 signed out; 400 bad id; 404 for another user's connection (the `findFirst` call includes `userId`); 200 passes `dryRun` through.
- [ ] **Step 6: UI.** `refillDetails(plaidAccountId, dryRun)` in `_utils/api.ts` next to `syncNow`, same error handling. `RefillDetails.tsx`: per connection, a "Check" button (dry run) and a "Fill" button. "Fill" is enabled only after a check in this session, when there is something to write (`syncedMatched + reportMatched > 0`) and either `syncedCandidates` is 0 or `syncedMatched / syncedCandidates >= MIN_MATCH_RATE` (0.9, in `_utils/constants.ts`). Shows the counts and the fill counts; uses HeroUI components and `useToast` as `DuplicateCheck.tsx` does. Mount it in `PlaidStatusPage.tsx` beside `DuplicateCheck`.
- [ ] **Step 7:** `pnpm vitest run src/lib/plaid/details src/app/api/plaid/refillDetails` plus the test files of any route you touched, `pnpm typecheck`, `pnpm lint` → PASS.

### Task B3: Mobile details route

**Files:**
- Create: `src/app/api/mobile/transactions/details/route.ts`, `route.test.ts`
- Create: `src/app/api/mobile/transactions/details/_utils/schemas.ts`, `types.ts`, `serialize.ts`, `serialize.test.ts`, `merchantSummary.ts`, `merchantSummary.test.ts`

**Interfaces:**
- Consumes: Prisma `PlaidTransactionDetail` (B1); `serializeFeedTransaction`, `dedupePendingPosted` from `@api/mobile/transactions/synced/_utils/feed`; `resolveAmount` from `@lib/reports/draftReport`; `isTransfer` from `@lib/reports/transfers/isTransfer`.
- Produces: `GET /api/mobile/transactions/details?transactionId=<string 1..200>` → `{ success: true, response: TransactionDetailsResponse }`:
  ```ts
  type TransactionDetailsResponse = {
    transaction: SerializedFeedTransaction | null;    // the live row's basics; null when no live row exists
    merchantName: string | null;
    originalDescription: string | null;
    authorizedDate: string | null;                    // YYYY-MM-DD
    authorizedDatetime: string | null;                // ISO
    datetime: string | null;                          // ISO
    logoUrl: string | null; website: string | null;
    paymentChannel: string | null; transactionCode: string | null; checkNumber: string | null;
    isoCurrencyCode: string | null; unofficialCurrencyCode: string | null;
    categoryPrimary: string | null; categoryDetailed: string | null; categoryIconUrl: string | null;
    merchantCategoryCode: string | null;
    paymentReferenceNumber: string | null; paymentMethod: string | null; paymentProcessor: string | null;
    location: { address: string | null; city: string | null; region: string | null; postalCode: string | null;
                country: string | null; lat: number | null; lon: number | null; storeNumber: string | null } | null;
    counterparties: { name: string; type: string; website: string | null; logoUrl: string | null; confidenceLevel: string | null }[];
    merchantSummary: { count: number; average: number; monthTotal: number; monthKey: string } | null;  // monthKey YYYY-MM
  };
  ```
  404 body: `{ success: false, error: 'Not found' }`.

- [ ] **Step 1: Failing tests for `summarizeMerchant(rows: SyncedTransaction[], monthKey: string)`** (pure): three spending rows 10, 20, 30 with one in `monthKey` → `{ count: 3, average: 20, monthTotal: <that row>, monthKey }`; a refund row (amount −5) is left out; `userAmountOverride` wins over `amount` (through `resolveAmount`); a pending row superseded by a posted one counts once (through `dedupePendingPosted`); only refunds → null; one payment → `count: 1`.
- [ ] **Step 2: Failing tests for `serializeDetails`** (pure): all-null or SQL-null location → `location: null`; snake_case JSON keys become camelCase; `raw` and `account_numbers` never appear in the output (assert on `JSON.stringify`); null `counterparties` → `[]`; no live row → `transaction: null`.
- [ ] **Step 3: Failing route tests** (mock `requireMobileUser` and prisma as `src/app/api/mobile/transactions/patchRoutes.test.ts` does):
  - auth failure returns the auth response and makes no query;
  - missing/empty `transactionId` → 400;
  - detail found by `(userId, transaction_id)`: the query's `where` contains `userId: 'user-1'` and its `select`/`omit` leaves `raw` out;
  - no detail by id, but a live row has `pending_transaction_id` equal to the parameter and that row's own id has a detail → 200 with it; both extra queries contain `userId`;
  - nothing found → 404; another user's id → 404 (same path);
  - detail found with no live row → 200, `transaction: null`;
  - merchant queries: every `where` contains `userId`; live rows are matched by `transaction_id` in the ids of details sharing the `merchant_entity_id`, OR case-insensitive `merchant_name`, with `userSoftDeleted: false`; skipped (summary null) when the detail has neither entity id nor name, or when the live row is a transfer.
- [ ] **Step 4: Implement.** `schemas.ts` holds the Zod query schema; `types.ts` the response types; `merchantSummary.ts` holds `summarizeMerchant` and the query helpers; `serialize.ts` holds `serializeDetails(detail, liveRow, summary)`. The route does auth → parse → lookups → merchant summary → respond. `monthKey` is the first seven characters of the live row's `date`, or of the detail's `authorized_date` when there is no live row; no usable date → summary null.
- [ ] **Step 5:** `pnpm vitest run src/app/api/mobile/transactions`, `pnpm typecheck`, `pnpm lint` → PASS. Walk the checklist at the end of `src/app/api/mobile/CLAUDE.md` and state each item in the report.

### Task M1: Mobile data layer, helpers, route, strings

**Files (mobile repo):**
- Modify: `types/index.ts` (add `TransactionDetails` = the `TransactionDetailsResponse` shape from B3, reusing the existing `SyncedTransaction` type for `transaction`), `services/api.ts` (`fetchTransactionDetails`), `lib/routes.ts`, `lib/i18n/locales/en.json`, `lib/i18n/locales/es.json`
- Create: `hooks/useTransactionDetails.ts`, `lib/transactionDetails.ts`

**Interfaces:**
- Produces:
  ```ts
  fetchTransactionDetails(transactionId: string): Promise<TransactionDetails>   // GET /api/mobile/transactions/details?transactionId=
  useTransactionDetails(transactionId: string | undefined)                      // useQuery, key ['transactionDetails', user?.email, transactionId]; enabled when both exist; no retry when ApiError.status === 404
  APP_ROUTES.TRANSACTION_DETAILS = '/transaction/details/[transactionId]'
  type TransactionDetailsHeader = { name: string; merchantName?: string | null; amount: number; date: string; pending?: boolean; category: string };
  getTransactionDetailsRoute(transactionId: string, header?: TransactionDetailsHeader): Href   // header values go as string params
  parseDetailsHeaderParams(params: Record<string, string | string[] | undefined>): TransactionDetailsHeader | null   // null unless name, amount, date and category are all usable
  // lib/transactionDetails.ts — pure:
  pickPaidVia(counterparties): string | null        // first whose type !== 'merchant' and confidenceLevel is 'HIGH' or 'VERY_HIGH'
  hasClockTime(iso: string | null): boolean         // false for null and for a time of exactly 00:00:00 UTC
  formatAddress(location): string | null            // "123 Main St, Austin TX 78701"; null when nothing to show
  buildMapsUrl(location): string | null             // https://www.google.com/maps/search/?api=1&query=<lat,lon or encoded address>
  normalizeWebsiteUrl(website: string | null): string | null   // adds https:// when no scheme
  ```
- Strings: add a `transactionDetails` block to both locale files with keys for: title, moreDetails, atThisMerchant, payments, average, inMonth (interpolates the month name), firstPayment, merchantLocation, website, store, openInMaps, openWebsite, payment, account, method, methodOnline, methodInStore, methodOther, paidVia, checkNumber, bankDetails, statementText, authorized, posted, notPostedYet, reference, noDetails, loadError, tryAgain, spent (interpolates amount), received (interpolates amount), couldNotOpenLink. Spanish values are real translations, not copies.

- [ ] **Step 1:** Add the types, API function and hook, following `fetchReportDetail` and the `useQuery` in `app/(app)/report/[id].tsx:58-63`.
- [ ] **Step 2:** Add the route constant and helpers next to `getReportRoute`.
- [ ] **Step 3:** Write `lib/transactionDetails.ts`.
- [ ] **Step 4:** Add the strings to both locale files.
- [ ] **Step 5:** `pnpm verify` → PASS.

### Task M2: Details screen

**Files (mobile repo):**
- Create: `app/(app)/transaction/details/[transactionId].tsx`
- Create: `components/transactionDetails/DetailsHero.tsx`, `DetailSection.tsx`, `DetailRow.tsx`, `MerchantSummaryCard.tsx`, `LocationSection.tsx`, `PaymentSection.tsx`, `BankDetailsCard.tsx`, `DetailsPlaceholder.tsx`

**Interfaces:**
- Consumes: everything M1 produces; `formatCurrency` (`lib/currency.ts`); `getCategoryLabel` and the category colour/emoji lookups already used by `components/transaction/TransactionHeader.tsx`; the `plaidAccounts` query as used in `app/(app)/(tabs)/activity.tsx:28-33` and the "Name ·1234" label from `components/AccountFilterChips.tsx:46` (lift that label into a small shared helper if it is inline, and use the helper in both places).
- Produces: the screen at `APP_ROUTES.TRANSACTION_DETAILS`.

- [ ] **Step 1:** Build the screen exactly to spec section 5 ("Hero", "Sections", "Header and navigation", "States", "Accessibility"). Header values come from `parseDetailsHeaderParams(useLocalSearchParams())`, falling back to `data.transaction` once loaded. Dates use the app language (`i18n.language` → locale, as `activity.tsx:23`); do not add another `formatDate` copy — put one locale-aware formatter in `lib/` if none fits and use it here.
- [ ] **Step 2:** Screen file stays composition-only (state, query, which sections render); markup lives in the components. Empty rows and empty sections are not rendered.
- [ ] **Step 3:** `Linking.openURL` calls are wrapped in try/catch and surface `couldNotOpenLink` through the app's existing inline error or alert pattern.
- [ ] **Step 4:** `pnpm verify` → PASS. Report plainly that nothing was run on a device.

### Task M3: Entry points

**Files (mobile repo):**
- Create: `components/transaction/MoreDetailsRow.tsx`
- Modify: `app/(app)/transaction/[id].tsx` (after `NotesField`), `app/(app)/(tabs)/activity.tsx:153`, `components/TransactionItem.tsx` (add `accessibilityRole="button"` when pressable)

**Interfaces:**
- Consumes: `useTransactionDetails`, `getTransactionDetailsRoute` (M1).

- [ ] **Step 1:** `MoreDetailsRow` copies the row markup of `components/transaction/CategoryField.tsx:22-36` with a "›". In the edit modal, call `useTransactionDetails(row.transactionId)` and render the row only when the query has data; pressing it pushes the details route with the row's saved values as the header. The modal stays mounted underneath; unsaved edits are untouched.
- [ ] **Step 2:** Activity rows get `onPress` → `router.push(getTransactionDetailsRoute(txn.transactionId, {...}))`.
- [ ] **Step 3:** `pnpm verify` → PASS.

---

## After all tasks

Whole-change review of both working trees against the spec, then report to the owner: files changed, checks run, what was not verified (device behaviour, the migration against a real database, real Plaid fill rates), and the rollout order (apply migration → deploy backend → dry run → refill → ship mobile).
