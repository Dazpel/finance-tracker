# Transaction details: store everything Plaid sends, show it in the mobile app

Date: 2026-12-29. Status: approved by the owner 2026-12-29; storage revised the same day (section 1).

Repos: `finance-tracker` (backend, this repo) and `finance-tracker-mobile` (Expo client, sibling directory).

## Intent

Plaid sends 33 fields per transaction. We store 10 and discard the rest in `mapTransaction`
(`src/lib/plaid/syncTransactions.ts:35-52`). The discarded data includes merchant logo and website, location,
payment channel, authorized date and time, currency, the detailed category and counterparties.

We want to keep all of it, and add a mobile screen that shows "extra information" about one transaction.
The owner also wants the whole Plaid object saved, so a field we did not give a column to can be recovered
later without calling Plaid again.

## Goals

1. Every transaction synced from now on stores the extra Plaid fields and the full Plaid object.
2. Transactions already stored get the same data through a one-off refill, where Plaid still returns them.
3. A mobile route returns the details of one transaction, scoped to the signed-in user.
4. A read-only mobile screen shows those details, reachable from the edit modal and from the Activity tab.

## Non-goals

- Web UI for transaction details. The website is little used; mobile comes first.
- An embedded map. It needs a native maps library and a new app build. "Open in Maps" is a link instead.
- Merchant phone number (needs Plaid Enrich, billed per transaction), receipts, disputes.
- Switching the category taxonomy to v2, or using `personal_finance_category` for totals.
- Adding columns to the `Transaction` table. Report rows reach their details through the Plaid id instead.
- Showing the new fields through the MCP server.

## Anti-goals

- Changing a report total, a category, an amount or a date on any existing row.
- Bumping `updatedAt` or `createdAt` on `SyncedTransaction` rows. `updatedAt` orders the corrections the AI
  categorizer learns from (`categorizeForUser.ts:92-107`); `createdAt` drives the mobile "new" marker
  (`transactions/synced/_utils/feed.ts:7-10`) and the duplicate guard.
- Making list queries heavier. Thirteen queries load whole `SyncedTransaction` rows with no `select`.
- Replacing or reinterpreting the legacy `category` column. Transfer detection, report totals and the AI
  signal tier all parse it.

## Constraints

- `plaid` SDK 53.0.0, imported from `plaid/legacy`; API version `2020-09-14`; product Transactions, US only.
- The sync request already sends `include_original_description: true`. Logo, counterparties and
  `personal_finance_category` are returned by default; no new request option is needed.
- Any new `public` table gets RLS enabled with no policies and no grants to `anon` or `authenticated`
  (`prisma/CLAUDE.md`, `src/app/api/mobile/CLAUDE.md`).
- Every mobile route starts with `requireMobileUser` and filters every query by `userId: auth.user.id`.
- The local `.env` has pointed at production (2026-12-28). There are no local DB or Plaid scripts in this
  project; one-off operations are built as session-authenticated routes or UI, not scripts.
- Migrations are applied by hand by the owner; nothing applies them at deploy time. The builder does **not**
  run `prisma migrate dev` or any other command that connects to the database. The builder writes the
  migration SQL file (hand-written, or `prisma migrate diff` from the schema, which needs no connection),
  and the owner reviews and applies it with `prisma migrate deploy`.
- Rollout order is fixed: the owner applies the migration **before** the backend code that writes to the
  new table is deployed. The detail write shares a database transaction with the main upsert, so a missing
  table would fail every sync that has added or modified transactions.
- Mobile strings go in both `lib/i18n/locales/en.json` and `es.json`. Mobile has no test runner; its check is
  `pnpm verify`. Android is the only active target.
- The mobile repo has 29 uncommitted modified files and one untracked file on `feat/2026-update`, including
  `app/(app)/transaction/[id].tsx`, `types/index.ts` and `services/api.ts`, which this work touches.
- The owner makes all commits.

## Approaches

**A. Side table (chosen).** A new table with one row per synced transaction, holding typed columns for what
we show, small JSON for location and counterparties, and the full Plaid object. The refill writes only to
this table, so it cannot disturb the main row or its timestamps, and whole-row list queries stay as light as
today. Cost: one new table with RLS and one join in the detail route.

**B. Columns on `SyncedTransaction`.** About 15 nullable columns on the existing table. Smallest schema
change, but a refill through Prisma would bump `updatedAt`, and a JSON column there would be loaded by every
query that has no `select`.

**C. Raw JSON only.** One blob per transaction. Keeps everything, but nothing is typed or queryable.

The owner picked A, with the full Plaid object from C added as one column on the side table.
Later the same day the owner asked that report rows get details too, so the side table is keyed by the
Plaid transaction id and shared by synced rows and report rows (see section 1).

## Design

### 1. Storage

Revised 2026-12-29 (owner): details must also serve the "normal" `Transaction` rows saved into reports
whenever they came from Plaid, not only `SyncedTransaction` rows. Many report rows have no synced row
behind them (older reports saved from the web page, pending rows since removed, removed connections).
So a detail row is keyed by the Plaid id, not by a synced row.

New model `PlaidTransactionDetail`, unique on `(userId, transaction_id)`.

| Column | Source |
|---|---|
| `userId` (FK to `User`) | owner of the row |
| `transaction_id` | Plaid's transaction id |
| `merchant_name`, `original_description` | same-named Plaid fields (report rows hold neither) |
| `authorized_date`, `authorized_datetime`, `datetime` | same-named Plaid fields |
| `logo_url`, `website`, `merchant_entity_id`, `merchant_category_code` | same-named Plaid fields |
| `payment_channel`, `transaction_code`, `check_number` | same-named Plaid fields |
| `iso_currency_code`, `unofficial_currency_code` | same-named Plaid fields |
| `pfc_primary`, `pfc_detailed`, `pfc_confidence_level`, `pfc_version`, `pfc_icon_url` | `personal_finance_category` and its icon URL |
| `payment_reference_number`, `payment_method`, `payment_processor` | `payment_meta` (the other five keys are documented as always null) |
| `location` (JSON) | `location` object |
| `counterparties` (JSON) | `counterparties`, without `account_numbers` |
| `raw` (JSON) | the whole Plaid transaction, without `counterparties[].account_numbers` |
| `createdAt`, `updatedAt` | app |

Plaid-origin columns keep Plaid's snake_case names, as `SyncedTransaction` already does. All Plaid-origin
columns except `transaction_id` and `raw` are nullable. Index `(userId, merchant_entity_id)` for the merchant
summary. `Transaction` gains an index on `(userId, transaction_id)`; it has none on that column today.

There is no foreign key to `SyncedTransaction` or `PlaidAccount`: a detail row must outlive the synced row
while a report row still uses its id. Lifetime is handled in code:
- A detail row is kept while any `SyncedTransaction` or `Transaction` row of that user has its
  `transaction_id`. The delete checks this itself, in one SQL statement.
- When the sync removes transactions, the details of those ids are deleted under this rule, in the same
  database transaction and after the synced rows.
- After a bank connection is removed (the synced rows cascade away with it), after a report is deleted, and
  after an approved report is re-saved, every detail row of the user that nothing uses is deleted. This
  covers the whole user, not only the rows that just went, so it also removes what an earlier failed cleanup
  left. A failure is logged and does not fail the user's action.
- Wherever a user's data is deleted, their detail rows are deleted too.

Hand-added and CSV rows carry a random id that never matches a Plaid id, so they never have details.

The mapping from a Plaid transaction to a detail row is one pure function, used by both the sync and the
refill, so the two can never disagree.

### 2. Sync

The main row's upsert stays exactly as it is today: one statement per transaction. For each chunk of
transactions, the same database transaction also replaces their detail rows in bulk (one delete and one
bulk insert), so a chunk of 100 costs about 102 statements. Writing the detail row inside each upsert was
rejected after review: it turns one statement into four or five and risks the sync's time limits on a
large first sync.

Removed transactions lose their detail row under the keep-if-referenced rule above. Pending to posted
needs no carryover: the posted row arrives with its own Plaid data. The detail fields do not belong in
`CarriedFields`.

### 3. Refill of existing transactions

A session-authenticated action on the web app, limited to the signed-in user's own connections. For one
connection at a time it:
1. collects the ids that have no detail yet: that connection's `SyncedTransaction` rows, plus the user's
   `Transaction` rows (report rows are not tied to a connection, so all of the user's are candidates);
2. pages `/transactions/get` over the date range those rows span (reusing the paging in
   `src/lib/plaid/duplicates/fetchPlaidTransactions.ts`);
3. inserts a detail row for each Plaid transaction whose id is among the candidates, skipping any that
   exist by then;
4. deletes the user's detail rows that nothing uses, in case a transaction was deleted while Plaid answered.

It writes **only** `PlaidTransactionDetail`. It never writes to `SyncedTransaction`, `Transaction` or
`PlaidCursor`.

It has a dry-run mode that writes nothing and reports: candidates (synced and report rows separately),
transactions Plaid returned, how many matched, and how many had each field filled (logo, website, location,
coordinates, a non-midnight time, payment channel, counterparties, detailed category). The owner runs the
dry run first, after deploy. It answers the two things nobody knows yet: whether `transaction_id`s match
what we stored, and which fields our banks actually fill.

The dry run gates one thing: if fewer than 90% of the transactions Plaid returned are ones we hold (a
synced row of that connection or a report row), the real refill is not offered. Our own rows are not the
measure: rows older than Plaid's history never come back (revised 2026-12-29 after the first staging run,
where 50 of 176 old rows blocked a fill whose ids matched 126 of 128). Fill rates gate nothing: the screen
hides empty rows and sections, and the API returns every field regardless.

It must run within the hosting function's time limit, so it works one connection at a time and can be
re-run safely.

Rows it cannot fill: hand-added and CSV rows, transactions Plaid no longer returns (Plaid holds roughly
90 days before each bank was linked, and nothing for removed connections), and report rows saved while
pending whose pending id Plaid has since dropped.

### 4. Mobile API

`GET /api/mobile/transactions/details?transactionId=<Plaid transaction_id>`

Keyed by `transaction_id` because every row the app holds has one: live rows and the frozen rows of
approved reports carry Plaid's id; hand-added and CSV rows carry a random UUID that matches nothing.

Lookup, always with `userId: auth.user.id`:
1. `PlaidTransactionDetail` and the live `SyncedTransaction` where `transaction_id` equals the parameter. If
   both exist, they are the answer.
2. Otherwise, the live `SyncedTransaction` whose `pending_transaction_id` equals the parameter, and the detail
   of that row's own `transaction_id`. This covers a report row saved while pending: the sync keeps the
   pending detail for the report, but the posted one is newer, so it is preferred.
3. If step 2 finds no detail, the detail from step 1, with the posted row if there is one.
4. If still none, 404. The app shows "No extra details for this transaction".

Response (inside the standard `{ success, response }` envelope):
- the typed detail fields, `location`, `counterparties`, `originalDescription`, `merchantName`;
- `transaction`: the live row's basics (name, merchant name, effective amount, date, pending, effective
  category, account id), or null when no live row exists;
- a merchant summary, or null.

`raw` is never returned.

Header values: the screen shows the values of the row the user tapped (passed by the app), so a report row
shows the amount, name and category the user sees in the report. `transaction` in the response is only the
fallback for when the app passed nothing.

Merchant summary rules (the author's call, kept deliberately simple):
- Source: the user's live `SyncedTransaction` rows only, all time. Frozen rows are not consulted.
- Match: live rows whose detail has the same `merchant_entity_id`, or whose `merchant_name` is the same
  compared case-insensitively. Rows the refill could not fill have no entity id, so the name match keeps
  them in.
- Included rows: not hidden (`userSoftDeleted` false), money out only (effective amount above zero, where
  effective amount is `userAmountOverride ?? amount`). Refunds and income are left out.
- Output: count, average, and the total for the calendar month of this transaction. The month comes from the
  live row; without one, from the user's `Transaction` row with that id if its date is an ISO date; last,
  from `authorized_date`.
- Null when the detail has neither an entity id nor a merchant name, or when the live row exists and is
  itself a transfer by the existing `isTransfer` rule.
- The month total is a merchant figure, not a report figure; it is not expected to reconcile with an
  approved report whose rows the user edited.

The list routes and their serializers do not change.

### 5. Mobile screen

A read-only pushed screen at `app/(app)/transaction/details/[transactionId].tsx` (path is the builder's to
adjust), following `app/(app)/report/[id].tsx` for param handling, fetch, loading and error states.
Mobile paths in this section are relative to the `finance-tracker-mobile` repo.

```
 <   Details                      (on scroll: "Merchant · -$42.10")

 + category tint ----------------------+
 | [logo]  Merchant name               |
 | -$42.10                             |
 | Dec 27, 2026                        |
 | [Food & Drink]  [Pending]           |
 +-------------------------------------+
 AT THIS MERCHANT
 | 12        | $38.20    | $96.40      |
 | Payments  | Average   | In December |
 MERCHANT LOCATION
 | (pin)   123 Main St, Austin TX 78701  (open) |
 | Store                            #4411 |
 | (globe) example.com                 (open) |
 PAYMENT
 | Account              Checking ·1234 |
 | Method                     In store |
 | Paid via                     Square |
 | Bank details                      v |      collapsed; opens to:
 |   Statement text                    |
 |   SQ *MERCHANT 4411 AUSTIN TX       |
 |   o Authorized   Dec 26, 7:42 PM    |
 |   o Posted       Dec 27             |
 |   Reference               8842119   |
```

#### Where the look comes from

What current apps agree on (Copilot Money, Mercury, Monzo, Revolut, Monarch, Google Wallet's 2026 redesign):
one dominant amount; neutral colour for spending and green only for money in; cents set smaller than the
dollars; a tinted category pill; a status shown only when it is unusual; raw bank data tucked away. Mercury
and Monarch show a transaction's stages as a small vertical timeline. Evidence for motion, loading and
empty states on this screen was not found in any app; those parts below are our own judgement.

Everything below uses the app's existing theme tokens and markup. No new dependency, no new app build.

#### Hero

- A card tinted with the category colour, in the style of the hero card in `app/(app)/category/[id].tsx`
  (background at about 8% of the category colour, border at about 30%). Left-aligned, like every other
  screen in the app.
- Logo: 48px rounded square (the app's tile shape, `components/transaction/TransactionHeader.tsx:33-38`),
  white background, React Native `Image`. When there is no logo, or the image fails to load, show the
  category emoji tile.
- Merchant name: up to two lines.
- Amount on its own line below the name, the largest text on the screen, with tabular figures and the cents
  at about 60% size. The amount is not placed to the right of the name: long names, Spanish and large text
  all squeeze that layout.
- Amount colour: money out is `text-text-primary` with a real minus sign. Money in is "+" in green:
  `text-revenue` in dark theme, stock Tailwind `emerald-700` in light theme, because `revenue` on the light
  background is 1.76:1 and unreadable. The category colour is never used for text.
- Date under the amount, formatted in the app's language as `app/(app)/(tabs)/activity.tsx:23` does (the
  formatter in `TransactionHeader.tsx:9` is fixed to en-US; do not reuse it).
- Category pill (tinted, emoji plus label) and, only when pending, a "Pending" pill with a clock icon.
  Posted is the normal case and gets no pill.
- Hero text uses `text-primary`, not `text-secondary`: secondary text on the tint fails contrast in light theme.

#### Sections

Container and section label are the existing grouped card, `app/(app)/menu.tsx:55-58`. Rows are label left,
value right, at least 48dp tall, with a hairline between visible rows. Extract one small row component,
since three sections use it. Long values (address, statement text) stack under their label and never truncate.

- **At this merchant:** three columns in one card, after `components/ExpenseSummary.tsx:30-71`: payments,
  average, and the month total labelled with the month's name ("In December"), since the total is for the
  transaction's month, not the current one. With a single payment, show "1 payment at this merchant"
  instead. Not tappable.
- **Merchant location:** address and website are the only tappable rows on the screen. Each has a leading
  Feather icon (`map-pin`, `globe`) and a trailing `external-link` icon; the app's ">" is kept for in-app
  navigation. They open with React Native `Linking` inside try/catch. If there is a website but no
  address, the section is titled "Website". The title says merchant location, not "where you paid".
- **Payment:** plain rows. Account name comes from the cached `plaidAccounts` query; the row is hidden if
  that list is empty. "Paid via" shows a counterparty only when its type is neither `merchant` nor `income_source` and its
  confidence is high or very high.
- **Bank details:** one card whose first row is the toggle, with a chevron. Collapsed every time the screen
  opens. Statement text is selectable so it can be copied. Authorized and posted dates are drawn as a
  two-dot timeline when both exist and differ; while pending, the second dot is hollow and reads
  "Not posted yet". A time of day is shown only when it is not exactly midnight (Plaid may send a default
  00:00:00).

A row with no data is not rendered; a section with no rows is not rendered.

#### Header and navigation

- Pinned bar as in `app/(app)/report/[id].tsx:243-258`, with a Feather `chevron-left` in a 48dp target.
- The title "Details" fades to "Merchant · amount" once the hero scrolls away (React Native `Animated`,
  opacity only).
- From the Activity tab: a normal push (the stack already slides from the right).
- From the edit modal: the same push on top of the modal, so Back returns to the modal with unsaved edits
  intact. The modal is never closed to make room: its edits are local state and would be lost. If a push on
  top of the modal misbehaves on Android, that comes back to the owner rather than being worked around.

#### States

| State | What shows |
|---|---|
| Loading, tapped row in cache | The real hero at once, then two placeholder cards. No shimmer. |
| Loading, nothing cached | Centered spinner, as `report/[id].tsx:149-156` |
| Error, row in cache | Hero stays; one card below with the message and "Try again" |
| Error, nothing cached | Full error screen, as `report/[id].tsx:158-188` |
| 404, or no detail fields | Hero stays; one quiet card: "No extra details for this transaction". No retry. |

#### Accessibility

- Each label/value row is read as one item. The amount has a spoken label ("Spent $42.10" /
  "Received $42.10"). The logo is hidden from the screen reader.
- Links use role `link`; the bank-details toggle uses role `button` with its expanded state.
- Text scaling stays on. Above about 1.3x font scale the three merchant figures stack as rows.
- Query key includes `user.email`, as every user-scoped key must.

#### Considered and left out

- Logo animating from the list into the hero: needs library upgrades and a new build.
- A real gradient, an embedded map thumbnail, a bottom sheet, a copy button: each needs a new native library.
- Segmented rows with gaps (the newest Android look): the rest of the app uses hairline cards; change it
  everywhere or nowhere.
- A centered hero: every other screen here is left-aligned.

#### Check on a device

Push on top of the modal and Android's back button from there; logos with transparent or white artwork in
both themes; selecting the statement text; largest system font size in Spanish.

Entry points:
- A "More details" row in the existing edit modal (`app/(app)/transaction/[id].tsx`, after `NotesField`).
  The modal requests the details when it opens and shows the row only once they load successfully, so
  hand-added and CSV rows, which have no details, never show a dead link.
- Tapping a row on the Activity tab opens the details screen directly. Today that tap does nothing.

## Order of work

1. Backend: table, migration with RLS, mapping function, sync writes, tests.
2. Backend: refill action with dry run. Deploy, run the dry run, read the fill rates.
3. Backend: details route with tests for scoping and the 404 cases.
4. Mobile: screen, entry points, strings in both languages.

## Left to the builder

- Exact Prisma relation and upsert shape, and index names. For RLS on the new table, the precedent is
  `prisma/migrations/20260503120000_enable_rls_lockdown/migration.sql:10-22`; no earlier migration both
  creates a table and enables RLS.
- Where the refill action lives in the web UI and how it reports its result.
- File split for the new backend code (types / constants / functions / schemas in separate files).
- Zod schema for the route's query string and the route's exact field names (camelCase on the wire, as the
  existing serializers do).
- Extracting a shared label/value row component on mobile, or repeating the `menu.tsx:58-89` markup.

## Calls made by the author, not the owner

- Merchant summary is part of the first version.
- Activity rows open the details screen rather than the edit modal.
- Bank account numbers inside counterparties are stripped from both `counterparties` and `raw`.
- The refill uses `/transactions/get`, not a sync replay from an empty cursor.
- Details are keyed by the Plaid id and shared by synced rows and report rows; nothing is copied onto `Transaction`.
- A removed transaction's details are kept only while a report row still uses its id.
- The header shows the tapped row's values; the API's live basics are only a fallback.
- The merchant summary rules in section 4.
- "More details" appears in the edit modal only after the details load.
- Fill rates from the dry run do not block the mobile work; only an id mismatch stops the refill.
- The whole visual design in section 5: left-aligned tinted hero, amount under the name, neutral amount for
  spending, the scroll title, the authorized/posted timeline.
