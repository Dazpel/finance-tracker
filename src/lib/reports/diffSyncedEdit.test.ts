import { describe, it, expect } from 'vitest';
import { diffSyncedEdit } from './diffSyncedEdit';

const PLAID = { amount: 50 };
const loaded = { category: ['Groceries'], amount: 50, notes: null };

describe('diffSyncedEdit', () => {
  it('returns nothing for an untouched row, whatever the live values are', () => {
    expect(diffSyncedEdit({ amount: 70 }, loaded, { ...loaded })).toEqual({});
  });

  it('treats the lowercase editor label as unchanged', () => {
    expect(diffSyncedEdit(PLAID, loaded, { ...loaded, category: ['groceries'] })).toEqual({});
  });

  it('records a changed category as a user correction', () => {
    expect(diffSyncedEdit(PLAID, loaded, { ...loaded, category: ['shopping'] })).toEqual({
      category: { userCategoryOverride: 'Shopping', categorySource: 'user' },
    });
  });

  it('does not write a category when none was sent', () => {
    expect(diffSyncedEdit(PLAID, loaded, { ...loaded, category: [] })).toEqual({});
  });

  it('sets a new amount override and clears it when reverting to Plaid', () => {
    expect(diffSyncedEdit(PLAID, loaded, { ...loaded, amount: 30 })).toEqual({
      amount: { userAmountOverride: 30 },
    });
    expect(diffSyncedEdit(PLAID, { ...loaded, amount: 20 }, { ...loaded, amount: 50 })).toEqual({
      amount: { userAmountOverride: null },
    });
  });

  it.each([null, undefined, Number.NaN])('ignores the amount %j', (amount) => {
    expect(diffSyncedEdit(PLAID, { ...loaded, amount: 20 }, { ...loaded, amount })).toEqual({});
  });

  it('writes changed and cleared notes, and treats empty as none', () => {
    expect(diffSyncedEdit(PLAID, loaded, { ...loaded, notes: 'Split' })).toEqual({ notes: { notes: 'Split' } });
    expect(diffSyncedEdit(PLAID, { ...loaded, notes: 'Split' }, { ...loaded, notes: undefined })).toEqual({
      notes: { notes: null },
    });
    expect(diffSyncedEdit(PLAID, { ...loaded, notes: '' }, { ...loaded, notes: undefined })).toEqual({});
  });
});
