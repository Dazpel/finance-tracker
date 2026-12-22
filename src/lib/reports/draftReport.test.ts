import { describe, it, expect, vi } from 'vitest';
import type { SyncedTransaction } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import {
  categoryToReportKey,
  computeReportTotals,
  monthDateRange,
  normalizeCategory,
  resolveAmount,
} from './draftReport';

const row = (overrides: Partial<SyncedTransaction> = {}): SyncedTransaction =>
  ({
    id: 'row-1',
    transaction_id: 'tx-1',
    name: 'Some merchant',
    merchant_name: null,
    amount: 10,
    category: ['Shopping'],
    userCategoryOverride: null,
    userAmountOverride: null,
    userSoftDeleted: false,
    ...overrides,
  }) as SyncedTransaction;

describe('normalizeCategory', () => {
  it('maps lowercase UI values and "and" spellings to the canonical Title Case', () => {
    expect(normalizeCategory('food & drink')).toBe('Food & Drink');
    expect(normalizeCategory('Food and Drink')).toBe('Food & Drink');
    expect(normalizeCategory('  bills AND utilities ')).toBe('Bills & Utilities');
    expect(normalizeCategory('revenue')).toBe('Revenue');
  });

  it('falls back to Others for empty or unknown input', () => {
    expect(normalizeCategory(null)).toBe('Others');
    expect(normalizeCategory(undefined)).toBe('Others');
    expect(normalizeCategory('')).toBe('Others');
    expect(normalizeCategory('Travel')).toBe('Others');
  });
});

describe('categoryToReportKey', () => {
  it('maps categories to Report columns', () => {
    expect(categoryToReportKey('health & wellness')).toBe('healthAndWellness');
    expect(categoryToReportKey('Fees and Adjustments')).toBe('feesAndAdjustments');
    expect(categoryToReportKey('nonsense')).toBe('others');
  });
});

describe('monthDateRange', () => {
  it('returns a half-open range for a regular month', () => {
    expect(monthDateRange({ month: 3, year: 2026 })).toEqual({ gte: '2026-03-01', lt: '2026-04-01' });
  });

  it('rolls December over into January of the next year', () => {
    expect(monthDateRange({ month: 12, year: 2025 })).toEqual({ gte: '2025-12-01', lt: '2026-01-01' });
  });
});

describe('resolveAmount', () => {
  it('prefers the user override when set', () => {
    expect(resolveAmount({ amount: 100, userAmountOverride: 40 })).toBe(40);
  });

  it('keeps an explicit zero override', () => {
    expect(resolveAmount({ amount: 100, userAmountOverride: 0 })).toBe(0);
  });

  it('falls back to the Plaid amount', () => {
    expect(resolveAmount({ amount: 100, userAmountOverride: null })).toBe(100);
  });
});

describe('computeReportTotals', () => {
  it('sums per category, negates expenses and nets total against revenue', () => {
    const totals = computeReportTotals([
      row({ id: 'a', userCategoryOverride: 'Groceries', amount: 50.5 }),
      row({ id: 'b', userCategoryOverride: 'Groceries', amount: 20.25 }),
      row({ id: 'c', userCategoryOverride: 'Car', amount: 30 }),
      row({ id: 'd', userCategoryOverride: 'Revenue', amount: -1000 }),
    ]);

    expect(totals.groceries).toBeCloseTo(70.75);
    expect(totals.car).toBe(30);
    expect(totals.revenue).toBe(1000);
    expect(totals.expenses).toBe(-100.75);
    expect(totals.total).toBe(899.25);
  });

  it('skips soft-deleted rows and applies amount overrides', () => {
    const totals = computeReportTotals([
      row({ id: 'a', userCategoryOverride: 'Shopping', amount: 100, userAmountOverride: 25 }),
      row({ id: 'b', userCategoryOverride: 'Shopping', amount: 500, userSoftDeleted: true }),
    ]);

    expect(totals.shopping).toBe(25);
    expect(totals.expenses).toBe(-25);
    expect(totals.total).toBe(-25);
  });

  it('excludes own-account transfers and card payments unless the user categorized them', () => {
    const totals = computeReportTotals([
      row({ id: 'a', userCategoryOverride: 'Groceries', amount: 40 }),
      row({ id: 'b', category: ['Payment', 'Credit Card'], amount: 900 }),
      row({ id: 'c', category: ['Transfer', 'Internal Account Transfer'], amount: -500 }),
      row({
        id: 'd',
        category: ['Transfer', 'Internal Account Transfer'],
        userCategoryOverride: 'Others',
        categorySource: 'ai',
        amount: 300,
      }),
      row({
        id: 'e',
        category: ['Payment', 'Credit Card'],
        userCategoryOverride: 'Bills & Utilities',
        categorySource: 'user',
        amount: 60,
      }),
    ]);

    expect(totals.groceries).toBe(40);
    expect(totals.billsAndUtilities).toBe(60);
    expect(totals.others).toBe(0);
    expect(totals.revenue).toBe(0);
    expect(totals.expenses).toBe(-100);
  });

  it('does not count a transfer-root outflow as revenue', () => {
    const totals = computeReportTotals([
      row({ id: 'a', name: 'Zelle to friend', category: ['Transfer', 'Debit'], amount: 75 }),
    ]);

    expect(totals.revenue).toBe(0);
    expect(totals.others).toBe(75);
  });

  it('returns all zeros for no rows', () => {
    const totals = computeReportTotals([]);
    expect(totals.expenses === 0).toBe(true);
    expect(totals.total).toBe(0);
    expect(totals.revenue).toBe(0);
  });
});
