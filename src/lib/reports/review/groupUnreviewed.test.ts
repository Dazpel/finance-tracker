import { describe, expect, it, vi } from 'vitest';

// The fixtures import the report code, which loads the Prisma client.
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import type { SyncedTransaction } from '@generated/prisma/client';
import { syncedRow } from '../testing/fixtures';
import { groupUnreviewed } from './groupUnreviewed';

const row = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, overrides) as unknown as SyncedTransaction;
const amazon = (n: number, overrides: Record<string, unknown> = {}) =>
  row(n, { merchant_name: 'Amazon', ...overrides });

describe('groupUnreviewed', () => {
  it('returns no groups for no rows', () => {
    expect(groupUnreviewed([])).toEqual([]);
  });

  it('groups rows with the same merchant and category', () => {
    const groups = groupUnreviewed([amazon(1, { amount: 10 }), amazon(2, { amount: 20 })]);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: 'amazon|out|Shopping', merchant: 'Amazon', category: 'Shopping', total: 30 });
    expect(groups[0].rows).toHaveLength(2);
  });

  it('separates categories of the same merchant', () => {
    const groups = groupUnreviewed([amazon(1), amazon(2, { userCategoryOverride: 'Groceries' })]);

    expect(groups.map((g) => g.category).sort()).toEqual(['Groceries', 'Shopping']);
  });

  it('separates money out from money in', () => {
    const groups = groupUnreviewed([amazon(1, { amount: 10 }), amazon(2, { amount: -10 })]);

    expect(groups.map((g) => g.total).sort((a, b) => a - b)).toEqual([-10, 10]);
  });

  it('never groups merchants without a correction key', () => {
    const groups = groupUnreviewed([row(1, { merchant_name: 'Venmo' }), row(2, { merchant_name: 'Venmo' })]);

    expect(groups.map((g) => g.id).sort()).toEqual(['row-1', 'row-2']);
    expect(groups.map((g) => g.rows.map((r) => r.id)).sort()).toEqual([['row-1'], ['row-2']]);
  });

  it('uses the corrected amount in the total', () => {
    const groups = groupUnreviewed([amazon(1, { amount: 100, userAmountOverride: 25 }), amazon(2, { amount: 10 })]);

    expect(groups[0].total).toBe(35);
  });

  it('rounds the total to cents', () => {
    expect(groupUnreviewed([amazon(1, { amount: 0.1 }), amazon(2, { amount: 0.2 })])[0].total).toBe(0.3);
  });

  it('orders groups by absolute total, then merchant', () => {
    const groups = groupUnreviewed([
      row(4, { merchant_name: 'Walmart', amount: 20 }),
      row(2, { merchant_name: 'Target', amount: 5 }),
      row(3, { merchant_name: 'Employer', amount: -50 }),
      row(1, { merchant_name: 'Costco', amount: 20 }),
    ]);

    expect(groups.map((g) => g.merchant)).toEqual(['Employer', 'Costco', 'Walmart', 'Target']);
  });

  it('orders the rows of a group by date, then id, newest first', () => {
    const groups = groupUnreviewed([
      amazon(1, { date: '2025-11-05' }),
      amazon(2, { date: '2025-11-09' }),
      amazon(3, { date: '2025-11-05' }),
    ]);

    expect(groups[0].rows.map((r) => r.id)).toEqual(['row-2', 'row-3', 'row-1']);
  });

  it.each([
    ['the trimmed merchant name', '  Amazon ', 'Amazon'],
    ['the name when the merchant name is null', null, 'AMZN Mktp'],
    ['the name when the merchant name is blank', '  ', 'AMZN Mktp'],
  ])('shows %s', (_label, merchant_name, expected) => {
    expect(groupUnreviewed([row(1, { merchant_name, name: 'AMZN Mktp' })])[0].merchant).toBe(expected);
  });

  it('uses the resolved category when the row has no override', () => {
    const groups = groupUnreviewed([
      amazon(1, { category: ['Shops'], userCategoryOverride: null, categorySource: null }),
    ]);

    expect(groups[0].category).toBe('Shopping');
  });
});
