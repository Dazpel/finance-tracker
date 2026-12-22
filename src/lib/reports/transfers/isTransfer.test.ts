import { describe, it, expect } from 'vitest';
import { isTransfer } from './isTransfer';

describe('isTransfer', () => {
  it('flags internal account transfers', () => {
    expect(isTransfer({ category: ['Transfer', 'Internal Account Transfer'] })).toBe(true);
    expect(isTransfer({ category: ['Transfer', 'Account Transfer'] })).toBe(true);
    expect(isTransfer({ category: ['Transfer', 'Keep the Change Savings Program'] })).toBe(true);
  });

  it('flags credit-card payments', () => {
    expect(isTransfer({ category: ['Payment', 'Credit Card'] })).toBe(true);
    expect(isTransfer({ category: ['Transfer', 'Credit Card'] })).toBe(true);
  });

  it('does not flag income or ambiguous transfers', () => {
    expect(isTransfer({ category: ['Transfer', 'Payroll'] })).toBe(false);
    expect(isTransfer({ category: ['Transfer', 'Deposit'] })).toBe(false);
    expect(isTransfer({ category: ['Transfer', 'Credit'] })).toBe(false);
    expect(isTransfer({ category: ['Transfer', 'Debit'] })).toBe(false);
    expect(isTransfer({ category: ['Transfer', 'Third Party', 'Venmo'] })).toBe(false);
    expect(isTransfer({ category: ['Transfer'] })).toBe(false);
  });

  it('does not flag other payments or spending', () => {
    expect(isTransfer({ category: ['Payment', 'Rent'] })).toBe(false);
    expect(isTransfer({ category: ['Payment'] })).toBe(false);
    expect(isTransfer({ category: ['Shops', 'Credit Card'] })).toBe(false);
    expect(isTransfer({ category: [] })).toBe(false);
  });

  it('lets an explicit user category win', () => {
    expect(
      isTransfer({ category: ['Payment', 'Credit Card'], categorySource: 'user' })
    ).toBe(false);
    expect(
      isTransfer({ category: ['Payment', 'Credit Card'], categorySource: 'ai' })
    ).toBe(true);
  });
});
