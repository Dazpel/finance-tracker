import { describe, expect, it } from 'vitest';
import { formatReportValue, isNetRefundValue } from './formatReportValue';

describe('formatReportValue', () => {
  it.each([
    ['groceries', 12.5, '12.50'],
    ['groceries', 12, '12'],
    ['groceries', 0, '0'],
    ['revenue', -100, '100'],
    ['expenses', -40.25, '-40.25'],
    ['total', 59.75, '59.75'],
    ['total', -5, '-5'],
  ])('leaves %s %d as %s', (key, value, expected) => {
    expect(formatReportValue(key, value)).toBe(expected);
    expect(isNetRefundValue(key, value)).toBe(false);
  });

  it.each([
    ['food & drink', -20, '+20'],
    ['foodAndDrink', -20.5, '+20.50'],
    ['expenses', 4.22, '+4.22'],
  ])('shows a net refund in %s as money in', (key, value, expected) => {
    expect(formatReportValue(key, value)).toBe(expected);
    expect(isNetRefundValue(key, value)).toBe(true);
  });
});
