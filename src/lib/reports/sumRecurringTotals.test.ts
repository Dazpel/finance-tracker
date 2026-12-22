import { describe, expect, it } from 'vitest';
import { sumRecurringTotals } from './sumRecurringTotals';

const row = (amount: number) => ({
  account_id: 'acc-1',
  stream_id: 'stream-1',
  description: 'Row',
  amount,
  last_date: '2024-01-01',
  frequency: 'MONTHLY',
});

describe('sumRecurringTotals', () => {
  it('is positive when more comes in than goes out', () => {
    expect(sumRecurringTotals({ inflowTransactions: [row(3000)], outflowTransactions: [row(1200.5)] })).toEqual({
      inflow: 3000,
      outflow: 1200.5,
      total: 1799.5,
    });
  });

  it('is negative when more goes out than comes in', () => {
    expect(sumRecurringTotals({ inflowTransactions: [], outflowTransactions: [row(10)] }).total).toBe(-10);
  });

  it('ignores the sign of a row and adds in cents', () => {
    expect(sumRecurringTotals({ inflowTransactions: [row(-0.1), row(0.2)], outflowTransactions: [] })).toEqual({
      inflow: 0.3,
      outflow: 0,
      total: 0.3,
    });
  });
});
