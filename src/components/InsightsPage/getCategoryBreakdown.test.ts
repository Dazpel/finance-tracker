import { describe, expect, it } from 'vitest';
import type { Transaction } from '@generated/prisma/browser';
import { getCategoryBreakdown } from './getCategoryBreakdown';

const tx = (amount: number, ...category: string[]) => ({ amount, category }) as Transaction;

const summarize = (transactions: Transaction[]) =>
  getCategoryBreakdown(['groceries', 'car', 'others'], transactions).map((d) => [
    d.category,
    d.amount,
    d.percentage,
  ]);

describe('getCategoryBreakdown', () => {
  it('keeps net refunds and shares out the spending of the rest', () => {
    expect(summarize([tx(75, 'Groceries'), tx(25, 'Travel'), tx(-10, 'Car'), tx(500, 'Shopping')])).toEqual([
      ['groceries', 75, 75],
      ['others', 25, 25],
      ['car', -10, null],
    ]);
  });

  it('keeps a fully refunded category without dividing by zero', () => {
    expect(summarize([tx(10, 'Car'), tx(-10, 'Car')])).toEqual([['car', 0, 0]]);
  });
});
