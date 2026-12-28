import { describe, expect, it } from 'vitest';
import type { CheckedCopy, CheckedPair } from '@lib/plaid/duplicates/types';
import { authorizedRepeatsDate, buildTicketText, countAuthorizedDates } from './ticket';

const copy = (transactionId: string, authorizedDate: string | null): CheckedCopy => ({
  transactionId,
  date: '2026-12-14',
  savedAt: '2026-12-28T12:00:00.000Z',
  hidden: false,
  plaid: {
    amount: 75.47,
    currency: 'USD',
    date: '2026-12-14',
    authorizedDate,
    pending: false,
    pendingTransactionId: null,
    originalDescription: 'PUBLIX #123',
  },
});
const pair = (first: string | null, second: string | null): CheckedPair => ({
  accountId: 'card-1',
  name: 'Publix',
  amount: 75.47,
  original: copy('first', first),
  lateCopy: copy('late', second),
  verdict: 'both',
  countedTwice: true,
});

describe('ticket details', () => {
  it('counts pairs by authorized date', () => {
    const pairs = [pair('2026-12-13', '2026-12-13'), pair('2026-12-13', '2026-12-14'), pair('2026-12-13', null)];
    expect(countAuthorizedDates(pairs)).toEqual({ same: 1, different: 1, missing: 1 });
  });

  it('knows when the authorized date only repeats the date', () => {
    expect(authorizedRepeatsDate([pair('2026-12-14', '2026-12-14')])).toBe(true);
    expect(authorizedRepeatsDate([pair('2026-12-14', '2026-12-14'), pair('2026-12-13', '2026-12-14')])).toBe(false);
    expect(authorizedRepeatsDate([])).toBe(false);
  });

  it('lists the ids support asks for, and copies Plaid no longer has', () => {
    const gone = pair('2026-12-13', null);
    gone.lateCopy.plaid = null;
    const text = buildTicketText({
      plaidAccountId: 'internal-id',
      institutionName: 'Coinbase One Card',
      error: null,
      pairsFound: 2,
      pairsCountedTwice: 2,
      pairsHidden: 0,
      source: { itemId: 'item-1', institutionId: 'ins_1', requestIds: ['r1', 'r2'], checkedAt: 'now' },
      pairs: [pair('2026-12-13', '2026-12-13'), gone],
    });

    for (const part of [
      'item_id: item-1',
      'institution_id: ins_1',
      'account_id: card-1',
      'request_id: r1, r2',
      'transaction_id first',
      'transaction_id late',
      'authorized_date: 2026-12-13',
      'amount: 75.47 USD',
      'original_description: PUBLIX #123',
      'no longer returned',
      '[confirm before sending]',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('internal-id');
  });
});
