import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/auth/requireMobileUser', () => ({
  requireMobileUser: async () => ({ ok: true, user: { id: 'user-1', email: 'me@example.com' } }),
}));
vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('@lib/reports/testing/fakePrisma');
  const fake = createFakePrisma();
  const expenseThreshold = { upsert: async () => ({ userId: 'user-1' }) };
  return { default: { ...fake.client, expenseThreshold }, fake };
});

import * as prismaModule from '@lib/prisma/prismaClient';
import type { createFakePrisma } from '@lib/reports/testing/fakePrisma';
import { reportRow, syncedRow } from '@lib/reports/testing/fixtures';
import { GET as getCurrentMonth } from '../current-month-report/route';
import { GET as getById } from './[id]/route';
import { GET as getByMonth } from './by-month/[monthKey]/route';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };

const REPORT_UUID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const request = () => new Request('http://localhost/');

const ROUTES = [
  ['detail', () => getById(request(), { params: Promise.resolve({ id: REPORT_UUID }) })],
  ['by-month', () => getByMonth(request(), { params: Promise.resolve({ monthKey: '2025-11' }) })],
  ['current-month', () => getCurrentMonth(request())],
] as const;

beforeEach(() => {
  // Only Date: the fixtures' month becomes the current one.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2025-11-15T12:00:00.000Z') });
  fake.reset({
    report: [reportRow({ id: REPORT_UUID, status: 'DRAFT', createdAt: new Date('2025-11-01T00:00:00.000Z') })],
    syncedTransaction: [syncedRow(1), syncedRow(2), syncedRow(3, { categorySource: 'user' })],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(ROUTES)('unreviewedCount in the %s response', (_name, call) => {
  it('counts the AI guesses of an open month', async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      response: { report: { id: REPORT_UUID }, monthLabel: 'November 2025', unreviewedCount: 2 },
    });
  });

  it('is 0 for an approved month', async () => {
    Object.assign(fake.rows('report')[0], { status: 'APPROVED' });

    expect(await (await call()).json()).toMatchObject({ response: { unreviewedCount: 0 } });
  });

  it("reads no transactions when the only report is another user's", async () => {
    Object.assign(fake.rows('report')[0], { userId: 'user-2' });

    await call();

    expect(fake.calls()).toEqual(['report.findFirst']);
  });
});

describe('current-month response without a report', () => {
  it('has a null report and a count of 0', async () => {
    fake.reset();

    const response = await getCurrentMonth(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, response: { report: null, unreviewedCount: 0 } });
  });
});
