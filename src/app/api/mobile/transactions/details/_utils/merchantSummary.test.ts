import { describe, expect, it, vi } from 'vitest';
import type { SyncedTransaction } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { summarizeMerchant } from './merchantSummary';

const row = (overrides: Partial<SyncedTransaction> = {}): SyncedTransaction =>
  ({
    transaction_id: 'tx-1',
    amount: 10,
    userAmountOverride: null,
    date: '2026-11-05',
    pending: false,
    pending_transaction_id: null,
    ...overrides,
  }) as SyncedTransaction;

describe('summarizeMerchant', () => {
  it('counts and averages every payment, and totals only the given month', () => {
    const rows = [
      row({ transaction_id: 'a', amount: 10, date: '2026-10-31' }),
      row({ transaction_id: 'b', amount: 20, date: '2026-12-01' }),
      row({ transaction_id: 'c', amount: 30, date: '2027-12-01' }),
    ];

    expect(summarizeMerchant(rows, '2026-12')).toEqual({
      count: 3,
      average: 20,
      monthTotal: 20,
      monthKey: '2026-12',
    });
  });

  it('leaves refunds out', () => {
    const rows = [row({ transaction_id: 'a', amount: 10 }), row({ transaction_id: 'b', amount: -5 })];

    expect(summarizeMerchant(rows, '2026-11')).toMatchObject({ count: 1, average: 10, monthTotal: 10 });
  });

  it('uses the amount the user corrected', () => {
    const rows = [row({ amount: 100, userAmountOverride: 25 })];

    expect(summarizeMerchant(rows, '2026-11')).toMatchObject({ average: 25, monthTotal: 25 });
  });

  it('counts a payment once when both its pending and posted rows are there', () => {
    const rows = [
      row({ transaction_id: 'pending-1', pending: true }),
      row({ transaction_id: 'posted-1', pending_transaction_id: 'pending-1' }),
    ];

    expect(summarizeMerchant(rows, '2026-11')).toMatchObject({ count: 1, monthTotal: 10 });
  });

  it('rounds to cents', () => {
    const rows = [
      row({ transaction_id: 'a', amount: 0.1 }),
      row({ transaction_id: 'b', amount: 0.2 }),
      row({ transaction_id: 'c', amount: 0.2 }),
    ];

    expect(summarizeMerchant(rows, '2026-11')).toMatchObject({ average: 0.17, monthTotal: 0.5 });
  });

  it('is null when there are only refunds, and when there are no rows', () => {
    expect(summarizeMerchant([row({ amount: -5 })], '2026-11')).toBeNull();
    expect(summarizeMerchant([], '2026-11')).toBeNull();
  });
});
