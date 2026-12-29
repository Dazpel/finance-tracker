import { describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import type { SyncedTransaction } from '@generated/prisma/client';
import { syncedRow } from '@lib/reports/testing/fixtures';
import { filterAndResolve } from './filter';

const row = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { pending: false, pending_transaction_id: null, ...overrides }) as unknown as SyncedTransaction;

describe('filterAndResolve', () => {
  it('keeps the counted rows of one category, in the given order', () => {
    const rows = [
      row(5),
      row(1, { pending: true }),
      row(2, { pending_transaction_id: 'tx-1' }),
      row(3, { userSoftDeleted: true }),
      row(4, { userCategoryOverride: null, category: ['Payment', 'Credit Card'] }),
      row(6, { userCategoryOverride: 'groceries' }),
    ];

    expect(filterAndResolve(rows, 'Shopping').map((r) => r.id)).toEqual(['row-5', 'row-2']);
    expect(filterAndResolve(rows, 'Groceries').map((r) => r.id)).toEqual(['row-6']);
  });

  it('drops a pending row even when its posted counterpart is in another category', () => {
    const rows = [row(1, { pending: true }), row(2, { pending_transaction_id: 'tx-1', userCategoryOverride: 'Car' })];

    expect(filterAndResolve(rows, 'Shopping')).toEqual([]);
  });
});
