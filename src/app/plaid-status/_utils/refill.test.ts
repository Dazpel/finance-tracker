import { describe, expect, it } from 'vitest';
import type { RefillResult } from '@lib/plaid/details/types';
import { canFill, hasTooFewMatches } from './refill';

const result = (overrides: Partial<RefillResult>): RefillResult => ({
  dryRun: true,
  syncedFilled: 0,
  syncedCandidates: 0,
  reportCandidates: 0,
  plaidReturned: 0,
  plaidKnown: 0,
  syncedMatched: 0,
  reportMatched: 0,
  written: 0,
  filled: {
    logo: 0,
    website: 0,
    location: 0,
    coordinates: 0,
    clockTime: 0,
    paymentChannel: 0,
    counterparties: 0,
    detailedCategory: 0,
  },
  ...overrides,
});

describe('refill gate', () => {
  it.each([
    ['90% of what Plaid returned is ours', { plaidReturned: 10, plaidKnown: 9, syncedMatched: 9 }, false, true],
    ['below 90%', { plaidReturned: 100, plaidKnown: 89, syncedMatched: 89 }, true, false],
    ['Plaid returned only strangers', { syncedCandidates: 10, plaidReturned: 10 }, true, false],
    [
      'old rows Plaid no longer returns do not block',
      { syncedCandidates: 176, plaidReturned: 128, plaidKnown: 126, syncedMatched: 126 },
      false,
      true,
    ],
    ['after a fill, nothing left to match', { syncedFilled: 126, plaidReturned: 128, plaidKnown: 126 }, false, false],
    ['only report rows', { reportCandidates: 3, plaidReturned: 1, plaidKnown: 1, reportMatched: 1 }, false, true],
    ['Plaid returned nothing', { syncedCandidates: 5 }, false, false],
    ['nothing to fill', {}, false, false],
  ])('%s', (_name, overrides, tooFew, fillable) => {
    expect(hasTooFewMatches(result(overrides))).toBe(tooFew);
    expect(canFill(result(overrides))).toBe(fillable);
  });

  it('does not allow a fill from the result of a fill', () => {
    expect(canFill(result({ dryRun: false, plaidReturned: 10, plaidKnown: 10, syncedMatched: 10 }))).toBe(false);
  });
});
