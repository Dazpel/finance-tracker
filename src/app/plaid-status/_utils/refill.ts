import type { RefillResult } from '@lib/plaid/details/types';
import { MIN_MATCH_RATE } from './constants';

// Measured against what Plaid returned, not against our rows: rows older than Plaid's history
// never come back, and they say nothing about whether the stored ids still match.
export const hasTooFewMatches = ({ plaidReturned, plaidKnown }: RefillResult): boolean =>
  plaidReturned > 0 && plaidKnown / plaidReturned < MIN_MATCH_RATE;

// Only a check allows a fill, so after a fill the user checks again first.
export const canFill = (result: RefillResult): boolean =>
  result.dryRun && result.syncedMatched + result.reportMatched > 0 && !hasTooFewMatches(result);
