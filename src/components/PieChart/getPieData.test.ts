import { describe, expect, it } from 'vitest';
import type { Transaction } from '@generated/prisma/browser';
import { getPieData } from './getPieData';

const tx = (amount: number, ...category: string[]) => ({ amount, category }) as Transaction;

const sumPercentages = (transactions: Transaction[]) =>
  getPieData(transactions).slices.reduce((sum, d) => sum + (d.percentage ?? 0), 0);

describe('getPieData', () => {
  it('gives slices to net spending only, adding up to 100%', () => {
    const rows = [
      tx(-5000, 'Revenue'),
      tx(100, 'Groceries'),
      tx(-25, 'Groceries'),
      tx(25, 'Car'),
      tx(10, 'Shopping'),
      tx(-60, 'Shopping'),
    ];
    const { legend, slices } = getPieData(rows);

    expect(slices.map((d) => [d.category, d.amount, d.percentage])).toEqual([
      ['groceries', 75, 75],
      ['car', 25, 25],
    ]);
    expect(sumPercentages(rows)).toBeCloseTo(100);
    expect(legend.map((d) => d.category)).toEqual(['revenue', 'groceries', 'car', 'shopping']);
    expect(legend.at(-1)).toMatchObject({ amount: -50, percentage: null });
  });

  it('has no slices when every category is a net refund', () => {
    const { legend, slices } = getPieData([tx(-20, 'Groceries'), tx(-5, 'Travel')]);

    expect(slices).toEqual([]);
    expect(legend.map((d) => [d.category, d.amount])).toEqual([
      ['others', -5],
      ['groceries', -20],
    ]);
  });

  it('gives no slice to float dust from a fully refunded category', () => {
    const { legend, slices } = getPieData([tx(0.1, 'Car'), tx(0.2, 'Car'), tx(-0.3, 'Car')]);

    expect(slices).toEqual([]);
    expect(legend[0].amount).toBe(0);
  });

  it('counts a row with several categories once', () => {
    const { legend } = getPieData([tx(40, 'Car', 'Shopping')]);
    expect(legend.map((d) => [d.category, d.amount])).toEqual([['car', 40]]);
  });
});
