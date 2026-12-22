import { describe, it, expect } from 'vitest';
import {
  formatPlaidTransactions,
  mapPlaidPathToDefaultCategory,
  mapDefaultCategoryToCustomCategory,
  mapPlaidCategoryToDefaultCategory,
} from './functions';

describe('mapDefaultCategoryToCustomCategory', () => {
  it('ignores keywords embedded inside other words', () => {
    expect(mapDefaultCategoryToCustomCategory('Coffee', 'Food & Drink')).toBe('Food & Drink');
    expect(mapDefaultCategoryToCustomCategory('United Airlines', 'Entertainment')).toBe('Entertainment');
    expect(mapDefaultCategoryToCustomCategory('Seattle Parking', 'Others')).toBe('Others');
    expect(mapDefaultCategoryToCustomCategory('Venmo Matt', 'Others')).toBe('Others');
    expect(mapDefaultCategoryToCustomCategory('Magic Kingdom', 'Others')).toBe('Others');
  });

  it('matches whole words and multi-word keys', () => {
    expect(mapDefaultCategoryToCustomCategory('ATT*BILL PAYMENT', 'Others')).toBe('Bills & Utilities');
    expect(mapDefaultCategoryToCustomCategory('AT&T Wireless', 'Others')).toBe('Bills & Utilities');
    expect(mapDefaultCategoryToCustomCategory('WINN-DIXIE #123', 'Shopping')).toBe('Groceries');
    expect(mapDefaultCategoryToCustomCategory("TRADER JOE'S 555", 'Shopping')).toBe('Groceries');
    expect(mapDefaultCategoryToCustomCategory('SHELL OIL 123', 'Others')).toBe('Car');
  });

  it('only applies Revenue keywords to inflows when the amount is known', () => {
    expect(mapDefaultCategoryToCustomCategory('Interest Charge', 'Others', 12)).toBe('Others');
    expect(mapDefaultCategoryToCustomCategory('Interest Paid', 'Others', -3)).toBe('Revenue');
    expect(mapDefaultCategoryToCustomCategory('Late Fee', 'Fees & Adjustments', 25)).toBe('Fees & Adjustments');
  });
});

describe('mapPlaidCategoryToDefaultCategory', () => {
  it('does not treat transfers as revenue or recreation as health', () => {
    expect(mapPlaidCategoryToDefaultCategory('Transfer')).toBe('Others');
    expect(mapPlaidCategoryToDefaultCategory('Recreation')).toBe('Entertainment');
    expect(mapPlaidCategoryToDefaultCategory('Shops')).toBe('Shopping');
  });
});

describe('abbreviated interest (INTRST PYMNT)', () => {
  it('is income only when money comes in', () => {
    expect(mapDefaultCategoryToCustomCategory('INTRST PYMNT', 'Others', -4.22)).toBe('Revenue');
    expect(mapDefaultCategoryToCustomCategory('INTRST PYMNT', 'Others', 4.22)).toBe('Others');
  });
});

describe('mapPlaidPathToDefaultCategory', () => {
  it('counts paychecks, deposits and earned interest as revenue only for money in', () => {
    expect(mapPlaidPathToDefaultCategory(['Transfer', 'Payroll'], -2000)).toBe('Revenue');
    expect(mapPlaidPathToDefaultCategory(['Transfer', 'Deposit'], -2000)).toBe('Revenue');
    expect(mapPlaidPathToDefaultCategory(['Transfer', 'Deposit'], 1000)).toBe('Others');
    expect(mapPlaidPathToDefaultCategory(['Interest', 'Interest Earned'], -4)).toBe('Revenue');
    expect(mapPlaidPathToDefaultCategory(['Transfer', 'Third Party', 'Venmo'], -20)).toBe('Others');
  });

  it('does not count interest charged as revenue', () => {
    expect(mapPlaidPathToDefaultCategory(['Interest', 'Interest Charged'], 25)).toBe('Fees & Adjustments');
  });

  it('is what the Transactions page uses', () => {
    const [row] = formatPlaidTransactions(
      [{ name: 'ACME CORP DIRECT DEP', category: ['Transfer', 'Payroll'], amount: -2000 }],
      false
    );
    expect(row.category).toEqual(['Revenue']);
  });
});

describe('store names written as one word', () => {
  it.each([
    ['EXXONMOBIL 4789', 'Car'],
    ['AUTOZONE 12', 'Car'],
    ['TRADER JOES #123', 'Groceries'],
    ['WHOLEFDS MIA', 'Groceries'],
  ])('%s is %s', (name, category) => {
    expect(mapDefaultCategoryToCustomCategory(name, 'Shopping', 40)).toBe(category);
  });
});
