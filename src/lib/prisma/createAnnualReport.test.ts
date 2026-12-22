import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { createAnnualReport } from './prismaFunctions';

describe('createAnnualReport', () => {
  it('only accepts approved monthly reports of the user', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const create = vi.fn();
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: 'user-1' }) },
      report: { findMany, create },
    } as unknown as PrismaClient;

    const result = await createAnnualReport(prisma, ['open-month'], '2026', 'a@b.c');

    expect(findMany.mock.calls[0][0].where).toMatchObject({
      userId: 'user-1',
      reportType: 'MONTHLY',
      status: 'APPROVED',
    });
    expect(result).toMatchObject({ success: false, status: 404 });
    expect(create).not.toHaveBeenCalled();
  });
});
