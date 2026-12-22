import { describe, expect, it } from 'vitest';
import { formatSpending, isNetRefund } from './formatSpending';

describe('formatSpending', () => {
  it('leaves spending unsigned and marks a net refund as money in', () => {
    expect(formatSpending(20)).toBe('$20.00');
    expect(formatSpending(0)).toBe('$0.00');
    expect(formatSpending(-20)).toBe('+$20.00');
  });

  it('does not take float dust for a refund', () => {
    expect(isNetRefund(-1e-15)).toBe(false);
    expect(formatSpending(-1e-15)).toBe('$0.00');
  });
});
