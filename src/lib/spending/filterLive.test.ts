import { describe, expect, it, vi } from 'vitest';

// The fixtures import the report code, which loads the Prisma client.
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import type { SyncedTransaction } from '@generated/prisma/client';
import { syncedRow } from '@lib/reports/testing/fixtures';
import { filterLiveRows } from './filterLive';

const row = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { pending: false, pending_transaction_id: null, ...overrides }) as unknown as SyncedTransaction;
const keptIds = (rows: SyncedTransaction[]) => filterLiveRows(rows).map((r) => r.id);

describe('filterLiveRows', () => {
  it('drops a pending row once its posted counterpart is present', () => {
    expect(keptIds([row(1, { pending: true }), row(2, { pending_transaction_id: 'tx-1' })])).toEqual(['row-2']);
  });

  it('keeps a pending row that has not posted', () => {
    expect(keptIds([row(1, { pending: true }), row(2, { pending_transaction_id: 'tx-9' })])).toEqual([
      'row-1',
      'row-2',
    ]);
  });

  it('drops the pending row even when the user deleted the posted one', () => {
    const rows = [row(1, { pending: true }), row(2, { pending_transaction_id: 'tx-1', userSoftDeleted: true })];

    expect(keptIds(rows)).toEqual([]);
  });

  it('drops soft-deleted rows and transfers, but keeps a transfer the user categorized', () => {
    const transfer = { category: ['Payment', 'Credit Card'] };
    const rows = [
      row(1, { userSoftDeleted: true }),
      row(2, transfer),
      row(3, { ...transfer, categorySource: 'user' }),
    ];

    expect(keptIds(rows)).toEqual(['row-3']);
  });
});
