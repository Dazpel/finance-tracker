import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@generated/prisma/client';
import { deleteUnreferencedDetails } from './cleanup';

const { executeRaw } = vi.hoisted(() => ({ executeRaw: vi.fn() }));

vi.mock('@lib/prisma/prismaClient', () => ({ default: { $executeRaw: executeRaw } }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('deleteUnreferencedDetails', () => {
  it('deletes, in one statement, the details of the user that no synced row and no report row uses', async () => {
    await deleteUnreferencedDetails("user-1' OR 1=1");

    expect(executeRaw).toHaveBeenCalledOnce();
    const [strings, ...values] = executeRaw.mock.calls[0];
    const statement = Prisma.sql(strings, ...values);
    // The user id is a parameter, never part of the text.
    expect(statement.values).toEqual(["user-1' OR 1=1"]);
    expect(statement.text.replace(/\s+/g, ' ').trim()).toBe(
      'DELETE FROM "PlaidTransactionDetail" AS detail WHERE detail."userId" = $1' +
        ' AND NOT EXISTS ( SELECT 1 FROM "SyncedTransaction" AS synced' +
        ' WHERE synced."userId" = detail."userId" AND synced."transaction_id" = detail."transaction_id" )' +
        ' AND NOT EXISTS ( SELECT 1 FROM "Transaction" AS report_row' +
        ' WHERE report_row."userId" = detail."userId" AND report_row."transaction_id" = detail."transaction_id" )'
    );
  });
});
