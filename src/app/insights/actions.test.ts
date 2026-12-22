import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, findMany } = vi.hoisted(() => ({ getUser: vi.fn(), findMany: vi.fn() }));

vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({ getAuthorizedSessionUser: getUser }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: { transaction: { findMany } } }));

import * as actions from './actions';

const { getTransactionsByDateRange } = actions;
const RANGE = { start: '2025-01-01', end: '2025-01-31' };

describe('insights server actions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getUser.mockResolvedValue({ id: 'user-1', email: 'a@b.c' });
    findMany.mockResolvedValue([]);
  });

  it('exposes only the date range query as a public endpoint', () => {
    expect(Object.keys(actions)).toEqual(['getTransactionsByDateRange']);
  });

  it('rejects a caller without an authorized session', async () => {
    getUser.mockResolvedValue(null);

    await expect(getTransactionsByDateRange(RANGE)).resolves.toMatchObject({ success: false });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('scopes the query by user', async () => {
    await expect(getTransactionsByDateRange(RANGE)).resolves.toEqual({ success: true, data: [] });
    expect(findMany.mock.calls[0][0].where).toEqual({
      userId: 'user-1',
      date: { gte: '2025-01-01', lte: '2025-01-31' },
    });
  });

  it.each([
    ['no argument', undefined],
    ['null', null],
    ['a Prisma operator', { start: { not: '' }, end: '2025-01-31' }],
    ['an impossible date', { start: '2025-02-30', end: '2025-03-01' }],
    ['a reversed range', { start: '2025-02-01', end: '2025-01-01' }],
  ])('rejects %s before querying', async (_, input) => {
    await expect(getTransactionsByDateRange(input as never)).resolves.toEqual({
      success: false,
      error: 'Invalid date range',
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('never returns the database error text', async () => {
    findMany.mockRejectedValue(new Error('secret detail'));

    await expect(getTransactionsByDateRange(RANGE)).resolves.toEqual({
      success: false,
      error: 'Failed to fetch transactions',
    });
  });
});
