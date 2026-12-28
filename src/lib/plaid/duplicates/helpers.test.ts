import type { Transaction } from 'plaid/legacy';
import { describe, expect, it } from 'vitest';
import { checkPair, findLateCopies, getCheckRange } from './helpers';
import type { SavedRow } from './types';

const row = (transaction_id: string, date: string, saved: string, extra: Partial<SavedRow> = {}): SavedRow => ({
  plaidAccountId: 'item-1',
  account_id: 'card',
  transaction_id,
  pending_transaction_id: null,
  name: 'Steel Edge CrossFit',
  amount: 2.5,
  date,
  createdAt: new Date(`${saved}T12:00:00Z`),
  ...extra,
});
const linked = { pending_transaction_id: 'p' };
const ids = (rows: SavedRow[]) =>
  findLateCopies(rows).map(({ original, lateCopy }) => [original.transaction_id, lateCopy.transaction_id]);

describe('findLateCopies', () => {
  it('finds a copy that was saved two weeks later', () => {
    expect(ids([row('late', '2026-12-08', '2026-12-22'), row('first', '2026-12-06', '2026-12-08', linked)])).toEqual([
      ['first', 'late'],
    ]);
  });

  it('pairs two copied purchases one to one', () => {
    const pairs = ids([
      row('a', '2026-12-06', '2026-12-08', linked),
      row('b', '2026-12-06', '2026-12-08', linked),
      row('a2', '2026-12-08', '2026-12-22'),
      row('b2', '2026-12-08', '2026-12-22'),
    ]);
    expect(pairs).toHaveLength(2);
    expect(new Set(pairs.flat()).size).toBe(4);
  });

  it('ignores real repeat purchases', () => {
    // Same day in one sync, the next day, and a weekly charge.
    expect(ids([row('a', '2026-12-06', '2026-12-08'), row('b', '2026-12-06', '2026-12-08')])).toEqual([]);
    expect(ids([row('a', '2026-12-06', '2026-12-08'), row('b', '2026-12-07', '2026-12-09')])).toEqual([]);
    expect(ids([row('a', '2026-12-01', '2026-12-02'), row('b', '2026-12-15', '2026-12-16')])).toEqual([]);
  });

  it('ignores late rows that have their own pending transaction, or another account or amount', () => {
    const first = row('first', '2026-12-06', '2026-12-08', linked);
    for (const extra of [linked, { account_id: 'other' }, { plaidAccountId: 'item-2' }, { amount: 3 }]) {
      expect(ids([first, row('late', '2026-12-08', '2026-12-22', extra)])).toEqual([]);
    }
  });
});

describe('checkPair', () => {
  const pair = { original: row('first', '2026-12-06', '2026-12-08'), lateCopy: row('late', '2026-12-08', '2026-12-22') };

  it.each([
    [['first', 'late'], 'both'],
    [['first'], 'onlyOriginal'],
    [['late'], 'onlyLateCopy'],
    [[], 'neither'],
  ])('Plaid has %j: %s', (plaidIds, verdict) => {
    const plaidById = new Map(plaidIds.map((id) => [id, { transaction_id: id } as Transaction]));
    expect(checkPair(pair, plaidById).verdict).toBe(verdict);
  });

  it('asks for some days around the pairs, never past today', () => {
    expect(getCheckRange([pair], new Date('2026-12-28T12:00:00Z'))).toEqual({
      startDate: '2026-11-29',
      endDate: '2026-12-15',
    });
    expect(getCheckRange([pair], new Date('2026-12-10T12:00:00Z')).endDate).toBe('2026-12-10');
  });
});
