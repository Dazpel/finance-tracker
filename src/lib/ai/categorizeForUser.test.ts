import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; userId: string; userCategoryOverride: string | null; categorySource: string | null };
type UpdateArgs = {
  where: { id: { in: string[] }; userId?: string; userCategoryOverride?: null };
  data: Partial<Row>;
};

const { rows, categorizeBatch } = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  categorizeBatch: vi.fn(),
}));

vi.mock('@lib/ai/categorize', () => ({
  categorizeBatch,
  FALLBACK_EXAMPLES: [],
  MIN_USER_EXAMPLES: 0,
  MAX_USER_EXAMPLES: 0,
}));

// Small in-memory table, so the write really is checked against the row as it is now.
vi.mock('@lib/prisma/prismaClient', () => ({
  default: {
    transaction: { findMany: async () => [] },
    syncedTransaction: {
      findMany: async ({ where }: { where: { userId: string; categorySource?: string } }) =>
        where.categorySource
          ? []
          : [...rows.values()]
              .filter((r) => r.userId === where.userId && r.userCategoryOverride === null)
              .map((r) => ({ id: r.id, name: r.id, merchant_name: null, category: [], amount: 5 })),
      updateMany: async ({ where, data }: UpdateArgs) => {
        const matched = [...rows.values()].filter(
          (r) =>
            where.id.in.includes(r.id) &&
            (where.userId === undefined || r.userId === where.userId) &&
            (where.userCategoryOverride === undefined || r.userCategoryOverride === where.userCategoryOverride)
        );
        matched.forEach((r) => Object.assign(r, data));
        return { count: matched.length };
      },
    },
  },
}));

import { categorizeForUser } from './categorizeForUser';

const assignAll = (inputs: { id: string }[]) => ({
  assignments: new Map(inputs.map(({ id }) => [id, { category: 'Shopping', source: 'ai' }])),
  modelFailure: null,
});

describe('categorizeForUser', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    rows.clear();
    for (const id of ['a', 'b']) {
      rows.set(id, { id, userId: 'user-1', userCategoryOverride: null, categorySource: null });
    }
    categorizeBatch.mockReset().mockImplementation(async (inputs) => assignAll(inputs));
  });

  it('writes the category and its source on pending rows', async () => {
    expect(await categorizeForUser('user-1')).toMatchObject({ updated: 2, failed: 0, bySource: { ai: 2 } });
    expect(rows.get('a')).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'ai' });
  });

  it('keeps a correction the user saves while the model is running, without counting a failure', async () => {
    categorizeBatch.mockImplementation(async (inputs) => {
      Object.assign(rows.get('a')!, { userCategoryOverride: 'Groceries', categorySource: 'user' });
      return assignAll(inputs);
    });

    expect(await categorizeForUser('user-1')).toMatchObject({ updated: 1, failed: 0, pendingCount: 2 });
    expect(rows.get('a')).toMatchObject({ userCategoryOverride: 'Groceries', categorySource: 'user' });
    expect(rows.get('b')).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'ai' });
  });

  it('categorizes a row again after the user cleared its category', async () => {
    Object.assign(rows.get('a')!, { userCategoryOverride: 'Groceries', categorySource: 'user' });
    expect(await categorizeForUser('user-1')).toMatchObject({ updated: 1 });

    Object.assign(rows.get('a')!, { userCategoryOverride: null, categorySource: null });
    expect(await categorizeForUser('user-1')).toMatchObject({ updated: 1 });
    expect(rows.get('a')).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'ai' });
  });

  it('saves lookup and signal rows when the model fails, and leaves the rest pending', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    categorizeBatch.mockResolvedValue({
      assignments: new Map([['a', { category: 'Car', source: 'signal' }]]),
      modelFailure: { ids: ['b'], error: new Error('model down') },
    });

    expect(await categorizeForUser('user-1')).toMatchObject({
      updated: 1,
      failed: 1,
      bySource: { signal: 1, ai: 0, fallback: 0 },
    });
    expect(rows.get('a')).toMatchObject({ userCategoryOverride: 'Car', categorySource: 'signal' });
    expect(rows.get('b')).toMatchObject({ userCategoryOverride: null, categorySource: null });
  });

  it('defaults to Others only the rows a successful response skipped', async () => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
    categorizeBatch.mockResolvedValue({
      assignments: new Map([['a', { category: 'Shopping', source: 'ai' }]]),
      modelFailure: null,
    });

    expect(await categorizeForUser('user-1')).toMatchObject({
      updated: 2,
      failed: 0,
      bySource: { ai: 1, fallback: 1 },
    });
    expect(rows.get('b')).toMatchObject({ userCategoryOverride: 'Others', categorySource: 'ai' });
  });
});
