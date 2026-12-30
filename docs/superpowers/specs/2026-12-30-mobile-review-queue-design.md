# Mobile review queue: design

Date: 2026-12-30. Status: approved by the owner 2026-12-30. Repos: `finance-tracker` (API) and `finance-tracker-mobile` (screens).

## Why

The approval screen shows totals per category but not which categories the AI guessed. The user either trusts the guesses or opens every category to check. The queue lists only the guesses, so a month can be checked quickly before it is approved.

Each answer also teaches the categorizer. It learns from categories the user chose (`categorySource = 'user'`) and never from its own guesses. Once a merchant is confirmed, its later transactions are usually filled by lookup and stay out of the queue, so the queue should shrink over time.

## Goals

- See how many categories in a month are unchecked guesses.
- Confirm or fix each one with one or two taps.
- See the remaining count before approving.

## Non-goals

- Blocking approval until the queue is empty.
- Reviewing approved months, whose rows are frozen copies without a source.
- A web version, notifications, swipe gestures, rules, or an accuracy score.
- Editing amounts or notes, or hiding transactions. The existing edit screen does that.

**It fails if** clearing it feels like a chore, or if it teaches the AI answers nobody looked at. That is why there is no "Confirm all" button.

## Approaches

| | How it works | Trade-off |
|---|---|---|
| **A. List grouped by merchant (chosen)** | One row per merchant and guessed category: "Starbucks, 6 transactions, Food & Drink ✓" | Fewest taps, and everything stays visible. Needs grouping logic. |
| B. Swipe cards | One transaction at a time; swipe to confirm or skip | Pleasant for ten items, slow for eighty. Repeats the same merchant. |
| C. Filter on the Activity tab | Add an "Unreviewed" filter and a ✓ to the existing feed | Least work, but the feed spans all months and is not tied to approval. |

Other apps: Monarch uses swipe cards with "Mark as reviewed" and "Skip for now", plus a dashboard banner shown only when something needs review. Copilot marks unreviewed rows and supports bulk review. This design takes the conditional banner and the bulk idea, limited to one merchant at a time.

## What counts as unreviewed

A `SyncedTransaction` in the report's month that:

1. survives `filterLiveRows`, so it is not hidden, not a transfer, and not a pending copy already replaced;
2. has posted at the bank; and
3. has `categorySource = 'ai'`, **or** has no `userCategoryOverride` yet (the AI has not run or failed, so the app shows a default guess).

Left out:

- `user`: already chosen by the user.
- `lookup`: copied from the user's own corrections.
- `signal`: fixed rules, such as gas station → Car.
- Older rows with an override but no source: there is no record of who chose it.

Bank-pending transactions wait until they post (changed by the owner on 2026-12-30, after review). The bank may label a transaction as a card payment or transfer only when it posts. An answer given earlier would carry over, override that label, and count the payment as spending. If one is still pending when the month is approved, its guess is frozen without appearing in the count; the 7-day grace period makes that rare.

## Grouping

Group by `makeCorrectionKey` (merchant plus money in or out) and the displayed category. That is the merchant definition the AI already learns with. Rows with no key (Venmo, Zelle, "SQ ...", bare payments) are never grouped, because each can be something different.

Order: largest absolute total first, then merchant name. While the list is in use, a reload keeps the order on screen and adds new groups at the end, so rows do not move under the user's finger.

## Screens

**Report screen**, above the categories, for open months with a count above zero:

```
┌──────────────────────────────────────┐
│ 12 guessed categories to check   ›   │
└──────────────────────────────────────┘
```

Home shows the same row under the summary card for the current month. Both disappear at zero. The number counts transactions, not groups.

**Review screen**, `/review/[reportId]`:

```
‹  Review December
   12 left

┌──────────────────────────────────────┐
│ Amazon                      $214.50  │
│ 4 transactions  ⌄                    │
│ [🛍 Shopping ▾]                 ( ✓ ) │
├──────────────────────────────────────┤
│ Blue Bottle                  $18.00  │
│ Dec 14                               │
│ [🍔 Food & Drink ▾]             ( ✓ ) │
└──────────────────────────────────────┘
```

- **✓** confirms the displayed category for the whole row and removes it.
- **Category chip** opens the existing `CategoryPickerSheet`. Picking a category saves it for the whole row and removes it. Picking the same category confirms it.
- **Tapping a group** expands it. Each transaction inside has its own chip and ✓, for when one Amazon order was groceries.
- **Tapping a single transaction** opens the existing details screen.
- **Leaving** needs no save; whatever is left stays in the queue.
- **Empty:** "All checked", a note that pending transactions show up once they post, and a button back to the report.
- **Loading and load errors** follow the report screen.
- **Failed save:** the row returns with an inline error, which stays until that row is answered. A save that gets no reply within 20 seconds counts as failed.
- **Double taps:** ✓ and the chip ignore taps for 400 ms after the list moves, because a confirmation has no undo and the next ✓ slides into the same place.
- **Failed refresh:** the list stays, with an inline error.
- **Month approved elsewhere** (`REPORT_APPROVED`): show the existing alert, refresh, and go back.

**Approve dialog:** when any are left, add one line: "12 guessed categories haven't been checked." Approve still works.

All text goes in both `en.json` and `es.json`. ✓ and the chip need accessibility labels naming the merchant and category, and touch targets of at least 44 points. No new packages.

## API

Both handlers live in `/api/mobile/reports/[id]/review` and follow `src/app/api/mobile/CLAUDE.md`. They accept only the user's own monthly, auto-maintained reports; anything else is 404. An approved report returns 409 with `REPORT_APPROVED`.

**GET** returns the groups:

```ts
{
  reportId: string;
  monthKey: string;
  unreviewedCount: number;
  groups: {
    id: string;            // stable list key
    merchant: string;
    category: string;      // displayed guess
    total: number;         // signed, Plaid convention
    transactions: SerializedCategoryTransactionSynced[];
  }[];
}
```

**POST** saves one answer:

```ts
{ ids: string[]; shownCategory: string; category: string }  // 1 to 200 ids
→ { updated: number; skipped: number }
```

1. Validate with Zod. Both categories must be canonical.
2. In one transaction, lock the open report with `lockReport`, so approval cannot run at the same time.
3. Re-read the rows by `id`, `userId` and the report's month. Skip any that are no longer unreviewed or whose category is no longer `shownCategory`. The user must not confirm something they did not see.
4. Set `userCategoryOverride = category` and `categorySource = 'user'`, with `userId` in the `where`.
5. If the category changed, refresh the report totals and check thresholds afterwards, as the edit endpoint does. The refresh reads the rows under the report lock, so overlapping answers cannot store older totals. A plain confirmation changes no totals, so it skips both.

**No spreading to other rows.** The edit endpoint copies a correction to the merchant's other transactions that month. This endpoint does not: a group already covers them, and changing one item in an expanded group must not change the rest. Later transactions still learn from the answer.

**Count:** add `unreviewedCount` to the report detail, by-month and current-month responses. It is 0 for approved and annual reports. Mobile treats a missing value as 0.

No schema change or migration.

## Code layout

- **Web:** `src/lib/reports/review/` holds `types.ts`, `selectUnreviewed.ts`, `groupUnreviewed.ts`, `countUnreviewed.ts`, `findReviewReport.ts`, `loadReviewQueue.ts` and `saveReview.ts`. The route holds only auth, parsing and the response.
- **Mobile:** `app/(app)/review/[reportId].tsx`, `components/review/`, `hooks/useReviewQueue.ts` and `hooks/useReviewMutation.ts`. API calls go in `services/api.ts`. Query keys include the user's email.
- **After a save**, mobile refreshes the queue, reports, current month, category lists and activity feed: at once when a category changed or the queue is empty, and otherwise one second after the last confirmation, which changes no totals.

## Testing

Web (Vitest):

- each source, no override, hidden rows, transfers and pending rows;
- grouping, including rows with no merchant key and money in versus out;
- another user's report or transaction ids change nothing;
- a stale `shownCategory` is skipped;
- an approved report returns 409;
- a confirmation leaves totals alone and a change refreshes them;
- other transactions from the merchant are not touched.

Mobile has no test runner: `pnpm verify`, then manual checks on Android in both languages and both themes.

## Rollout

Deploy the API first, then the mobile update. December 2026 becomes approvable on 8 January 2027 (UTC), after the 7-day grace period. The queue also works before then, while the month is a draft.

## Risks

- **A careless confirmation teaches the wrong category.** The merchant lookup uses a majority vote, so confirming six wrong rows outweighs one later correction. Leaving out "Confirm all" limits this; fixing the rows on the edit screen reverses it.
- **Learning reads only the latest 500 corrections.** Confirmations use that space faster. Known merchants stop entering the queue, so this should level off; raise the limit if older corrections stop applying.
- **Queue size is unknown.** I have not measured how many AI guesses a real month has. If it is usually under ten, grouping matters less.

## Decisions approved with this design

1. Grouped list instead of swipe cards.
2. Approval is never blocked.
3. Only AI guesses and uncategorized rows appear, not rule or lookup results.
4. No "Confirm all" button.
5. An entry point on Home as well as on the report.
