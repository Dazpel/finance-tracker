import type { LateCopyRule } from './types';

// The second copy of a purchase was saved 12-14 days after the first.
export const EXPECTED_SAVE_GAP_DAYS = 14;

// For the /plaid-status check. Wide: it only shows pairs to the user.
export const CHECK_RULE: LateCopyRule = { minSaveGapDays: 10, maxSaveGapDays: 21, requireLinkedOriginal: false };

// For the sync. Strict: it hides rows without asking, and hiding a real purchase is
// worse than showing a duplicate.
export const GUARD_RULE: LateCopyRule = { minSaveGapDays: 11, maxSaveGapDays: 16, requireLinkedOriginal: true };

// The only connections known to send late copies. The /plaid-status check looks at all
// of them, so a new one shows up there first.
export const GUARDED_INSTITUTIONS: readonly string[] = ['Coinbase One Card'];

// Tells rows hidden by the sync apart from rows the user removed. The copies hidden by
// hand on 2026-12-28 carry the same text, after ' | ' when they already had a note.
export const HIDDEN_COPY_NOTE = 'Deleted because its duplicated';
export const NOTE_SEPARATOR = ' | ';

// After a longer pause in syncing, a real repeat purchase is also saved late and would
// look like a copy, so nothing is hidden then.
export const MAX_SYNC_PAUSE_DAYS = 3;

// The second copy is dated the same day as the first or a few days later.
export const MAX_DATE_SHIFT_DAYS = 5;

export const LOOKBACK_DAYS = 180;

// Plaid may have moved a date since we saved it, so ask for some days around the pairs.
export const DATE_PADDING_DAYS = 7;

// Plaid's per-request page cap for /transactions/get.
export const PLAID_PAGE_SIZE = 500;
