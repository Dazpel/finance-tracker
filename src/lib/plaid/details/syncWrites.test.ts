import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from 'plaid/legacy';
import { Prisma } from '@generated/prisma/client';
import { mapTransactionDetail } from './mapTransactionDetail';
import { removeDetailsOp, replaceDetailOps } from './syncWrites';
import { deleteUnreferencedDetailsSql } from './unreferencedDetailsSql';

const { deleteMany, createMany, executeRaw } = vi.hoisted(() => ({
  deleteMany: vi.fn(),
  createMany: vi.fn(),
  executeRaw: vi.fn(),
}));

vi.mock('@lib/prisma/prismaClient', () => ({
  default: { plaidTransactionDetail: { deleteMany, createMany }, $executeRaw: executeRaw },
}));

const transaction = (transaction_id: string, website = 'merchant.test'): Transaction =>
  ({
    transaction_id,
    account_id: 'acc-1',
    amount: 42.1,
    date: '2026-12-27',
    name: 'SQ *MERCHANT',
    website,
  }) as unknown as Transaction;

const detailRow = (t: Transaction) => ({ ...mapTransactionDetail(t), userId: 'user-1' });

beforeEach(() => {
  vi.resetAllMocks();
  deleteMany.mockReturnValue('delete');
  createMany.mockReturnValue('create');
  executeRaw.mockReturnValue('raw delete');
});

describe('replaceDetailOps', () => {
  it('returns nothing for an empty list', () => {
    expect(replaceDetailOps([], 'user-1')).toEqual([]);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it('deletes the old rows, then creates one per transaction', () => {
    const [first, second] = [transaction('tx-1'), transaction('tx-2')];

    expect(replaceDetailOps([first, second], 'user-1')).toEqual(['delete', 'create']);
    expect(deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', transaction_id: { in: ['tx-1', 'tx-2'] } },
    });
    expect(createMany).toHaveBeenCalledExactlyOnceWith({
      data: [detailRow(first), detailRow(second)],
      skipDuplicates: true,
    });
  });

  it('keeps the later version of a repeated transaction', () => {
    const later = transaction('tx-1', 'new.test');

    replaceDetailOps([transaction('tx-1', 'old.test'), later], 'user-1');

    expect(createMany.mock.calls[0][0].data).toStrictEqual([detailRow(later)]);
  });
});

describe('removeDetailsOp', () => {
  it('deletes only the removed ids, and only those nothing uses any more', () => {
    expect(removeDetailsOp('user-1', ['tx-1', 'tx-2'])).toBe('raw delete');

    const [strings, ...values] = executeRaw.mock.calls[0];
    const statement = Prisma.sql(strings, ...values);
    expect(statement.values).toEqual(['user-1', 'tx-1', 'tx-2']);
    expect(statement.text.startsWith(deleteUnreferencedDetailsSql('user-1').text)).toBe(true);
    expect(statement.text).toMatch(/\)\s+AND detail\."transaction_id" IN \(\$2,\$3\)$/);
  });
});
