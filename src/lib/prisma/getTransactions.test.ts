import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { getTransactions } from './prismaFunctions';

const setup = () => {
  const findUnique = vi.fn().mockResolvedValue(null);
  return { findUnique, prisma: { report: { findUnique } } as unknown as PrismaClient };
};

describe('getTransactions', () => {
  it('excludes child reports and rows of another user from an annual report', async () => {
    const { findUnique, prisma } = setup();

    await getTransactions(prisma, 'user-1', 'ANNUAL', 'report-1');

    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'report-1', userId: 'user-1' },
      select: {
        childReports: {
          where: { userId: 'user-1' },
          select: { transactions: { where: { userId: 'user-1' } } },
        },
      },
    });
  });

  it('filters the rows of a monthly report by user', async () => {
    const { findUnique, prisma } = setup();

    await getTransactions(prisma, 'user-1', 'MONTHLY', 'report-1');

    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'report-1', userId: 'user-1' },
      select: expect.objectContaining({ transactions: { where: { userId: 'user-1' } } }),
    });
  });
});
