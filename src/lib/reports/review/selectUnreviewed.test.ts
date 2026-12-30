import { describe, expect, it, vi } from 'vitest';

// The fixtures import the report code, which loads the Prisma client.
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import type { SyncedTransaction } from '@generated/prisma/client';
import { syncedRow } from '../testing/fixtures';
import { selectUnreviewed } from './selectUnreviewed';

const row = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { pending: false, pending_transaction_id: null, ...overrides }) as unknown as SyncedTransaction;
const selectedIds = (rows: SyncedTransaction[]) => selectUnreviewed(rows).map((r) => r.id);

describe('selectUnreviewed', () => {
  it('keeps a category guessed by the AI', () => {
    expect(selectedIds([row(1, { categorySource: 'ai' })])).toEqual(['row-1']);
  });

  it('keeps a row that has no category override yet', () => {
    expect(selectedIds([row(1, { userCategoryOverride: null, categorySource: null })])).toEqual(['row-1']);
  });

  it.each(['user', 'lookup', 'signal'])('drops a category set by "%s"', (categorySource) => {
    expect(selectedIds([row(1, { categorySource })])).toEqual([]);
  });

  it('drops an older row whose override has no recorded source', () => {
    expect(selectedIds([row(1, { categorySource: null })])).toEqual([]);
  });

  it('drops a row the user removed', () => {
    expect(selectedIds([row(1, { userSoftDeleted: true })])).toEqual([]);
  });

  it('drops a transfer between own accounts', () => {
    expect(selectedIds([row(1, { category: ['Transfer', 'Internal Account Transfer'] })])).toEqual([]);
  });

  it.each(['ai', null])('leaves out a pending row until it posts (source %s)', (categorySource) => {
    expect(selectedIds([row(1, { pending: true, categorySource, userCategoryOverride: null })])).toEqual([]);
  });

  it('returns only the posted row of a pending and posted pair', () => {
    expect(selectedIds([row(1, { pending: true }), row(2, { pending_transaction_id: 'tx-1' })])).toEqual(['row-2']);
  });

  it('returns nothing when the user already categorized the posted row of a pair', () => {
    const rows = [row(1, { pending: true }), row(2, { pending_transaction_id: 'tx-1', categorySource: 'user' })];

    expect(selectedIds(rows)).toEqual([]);
  });
});
