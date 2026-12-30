import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('../testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: fake.client, fake };
});

import * as prismaModule from '@lib/prisma/prismaClient';
import type { Report } from '@generated/prisma/client';
import type { createFakePrisma } from '../testing/fakePrisma';
import { REPORT_ID, reportRow, syncedRow, USER_ID } from '../testing/fixtures';
import { countUnreviewed } from './countUnreviewed';
import { loadReviewQueue } from './loadReviewQueue';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };

const amazon = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { merchant_name: 'Amazon', ...overrides });
const load = () => loadReviewQueue(USER_ID, REPORT_ID);
const count = (overrides: Record<string, unknown> = {}) =>
  countUnreviewed(reportRow(overrides) as unknown as Report);
const listedIds = async () => {
  const queue = await load();
  if (!queue.ok) throw new Error(queue.reason);
  return queue.groups.flatMap((group) => group.rows.map((row) => row.id)).sort();
};

beforeEach(() => {
  fake.reset({
    report: [reportRow()],
    syncedTransaction: [
      amazon(1),
      amazon(2),
      syncedRow(3, { merchant_name: 'Costco', userCategoryOverride: 'Groceries' }),
      syncedRow(4, { categorySource: 'user' }),
    ],
  });
});

describe('loadReviewQueue', () => {
  it.each(['PENDING_APPROVAL', 'DRAFT'])('loads a %s report and counts rows, not groups', async (status) => {
    Object.assign(fake.rows('report')[0], { status });

    const queue = await load();

    expect(queue).toMatchObject({ ok: true, monthKey: '2025-11', unreviewedCount: 3 });
    expect(queue.ok && queue.groups.map((group) => group.merchant)).toEqual(['Amazon', 'Costco']);
  });

  it.each([
    ["another user's report", { userId: 'user-2' }],
    ['an unknown id', { id: 'report-2' }],
    ['an annual report', { reportType: 'ANNUAL' }],
    ['a hand-made report', { autoMaintainedAt: null }],
    ['a report without a month', { month: null }],
    ['a report without a year', { year: null }],
  ])('does not find %s', async (_label, overrides) => {
    fake.rows('report')[0] = reportRow(overrides);

    expect(await load()).toEqual({ ok: false, reason: 'NOT_FOUND' });
    expect(fake.calls()).not.toContain('syncedTransaction.findMany');
  });

  it('refuses an approved report', async () => {
    Object.assign(fake.rows('report')[0], { status: 'APPROVED' });

    expect(await load()).toEqual({ ok: false, reason: 'APPROVED' });
  });

  it("leaves out another user's rows and other months", async () => {
    fake.rows('syncedTransaction').push(
      amazon(5, { userId: 'user-2' }),
      amazon(6, { date: '2025-12-01' }),
      amazon(7, { date: '2025-10-31' })
    );

    expect(await listedIds()).toEqual(['row-1', 'row-2', 'row-3']);
  });

  it('leaves out a row that has not posted yet, from the list and the count', async () => {
    fake.rows('syncedTransaction').push(amazon(5, { pending: true }));

    expect(await listedIds()).toEqual(['row-1', 'row-2', 'row-3']);
    expect(await count()).toBe(3);
  });

  it('leaves out a pending row whose posted copy is already reviewed', async () => {
    fake.rows('syncedTransaction').push(
      amazon(5, { pending: true }),
      amazon(6, { pending: false, pending_transaction_id: 'tx-5', categorySource: 'user' })
    );

    expect(await listedIds()).toEqual(['row-1', 'row-2', 'row-3']);
    expect(await count()).toBe(3);
  });
});

describe('countUnreviewed', () => {
  it.each([
    ['approved', { status: 'APPROVED' }],
    ['annual', { reportType: 'ANNUAL' }],
    ['hand-made', { autoMaintainedAt: null }],
    ['month-less', { month: null }],
  ])('is 0 for an %s report without reading its rows', async (_label, overrides) => {
    expect(await count(overrides)).toBe(0);
    expect(fake.calls()).toEqual([]);
  });

  it.each(['PENDING_APPROVAL', 'DRAFT'])("equals the queue's count for a %s report", async (status) => {
    Object.assign(fake.rows('report')[0], { status });
    fake.rows('syncedTransaction').push(amazon(5, { userId: 'user-2' }), amazon(6, { date: '2025-12-01' }));

    expect(await load()).toMatchObject({ unreviewedCount: 3 });
    expect(await count({ status })).toBe(3);
  });
});
