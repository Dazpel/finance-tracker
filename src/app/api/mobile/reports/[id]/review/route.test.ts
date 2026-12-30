import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireMobileUser, upsertCurrentMonthDraftReport, checkThresholdsAndNotify } = vi.hoisted(() => ({
  requireMobileUser: vi.fn(),
  upsertCurrentMonthDraftReport: vi.fn(),
  checkThresholdsAndNotify: vi.fn(),
}));

vi.mock('@lib/auth/requireMobileUser', () => ({ requireMobileUser }));
vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('@lib/reports/testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: fake.client, fake };
});
vi.mock('@lib/reports/draftReport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@lib/reports/draftReport')>()),
  upsertCurrentMonthDraftReport,
}));
vi.mock('@lib/notifications/thresholdCheck', () => ({ checkThresholdsAndNotify }));

import * as prismaModule from '@lib/prisma/prismaClient';
import type { createFakePrisma } from '@lib/reports/testing/fakePrisma';
import { reportRow, syncedRow, USER_ID } from '@lib/reports/testing/fixtures';
import { GET, POST } from './route';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };

const REPORT_UUID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const rowUuid = (n: number) => `7b1d4c52-0a3e-4f86-8c21-${String(n).padStart(12, '0')}`;
const amazon = (n: number, overrides: Record<string, unknown> = {}) =>
  syncedRow(n, { id: rowUuid(n), merchant_name: 'Amazon', pending: false, ...overrides });

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (id = REPORT_UUID) => GET(new Request('http://localhost/'), params(id));
const postRaw = (body: string, id = REPORT_UUID) =>
  POST(new Request('http://localhost/', { method: 'POST', body }), params(id));

const confirmation = { ids: [rowUuid(1), rowUuid(2)], shownCategory: 'Shopping', category: 'Shopping' };
const change = { ...confirmation, category: 'Groceries' };
const post = (body: unknown = confirmation, id?: string) => postRaw(JSON.stringify(body), id);
const storedCategories = () => fake.rows('syncedTransaction').map((row) => row.userCategoryOverride);

const HANDLERS = [
  ['GET', get],
  ['POST', (id?: string) => post(change, id)],
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  requireMobileUser.mockResolvedValue({ ok: true, user: { id: USER_ID, email: 'me@example.com' } });
  fake.reset({
    report: [reportRow({ id: REPORT_UUID })],
    syncedTransaction: [amazon(1), amazon(2, { amount: 5.5, date: '2025-11-06' })],
  });
});

describe.each(HANDLERS)('%s mobile report review', (_method, call) => {
  it('returns the auth failure without querying', async () => {
    const denied = Response.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    requireMobileUser.mockResolvedValue({ ok: false, response: denied });

    expect(await call()).toBe(denied);
    expect(fake.calls()).toEqual([]);
  });

  it('rejects a malformed report id without querying', async () => {
    const response = await call('nope');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, error: 'Invalid id' });
    expect(fake.calls()).toEqual([]);
  });

  it("answers 404 for another user's report", async () => {
    Object.assign(fake.rows('report')[0], { userId: 'user-2' });

    const response = await call();

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, error: 'Not found' });
  });

  it('answers 409 REPORT_APPROVED for an approved month', async () => {
    Object.assign(fake.rows('report')[0], { status: 'APPROVED' });

    const response = await call();

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      success: false,
      error: 'The report for this month is already approved',
      code: 'REPORT_APPROVED',
    });
    expect(storedCategories()).toEqual(['Shopping', 'Shopping']);
  });

  it('answers 500 and logs when the database fails', async () => {
    const failure = new Error('database down');
    vi.spyOn(prismaModule.default.report, 'findFirst').mockRejectedValueOnce(failure);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: 'Internal server error' });
    expect(log).toHaveBeenCalledExactlyOnceWith('[/api/mobile/reports/[id]/review]', failure);
  });
});

describe('GET mobile report review', () => {
  it('returns the groups with serialized transactions', async () => {
    const response = await get();

    const serialized = (n: number, amount: number, date: string) => ({
      source: 'synced',
      id: rowUuid(n),
      transactionId: `tx-${n}`,
      name: `Store ${n}`,
      merchantName: 'Amazon',
      amount,
      date,
      pending: false,
      category: 'Shopping',
      notes: null,
      userCategoryOverride: 'Shopping',
      userAmountOverride: null,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      response: {
        reportId: REPORT_UUID,
        monthKey: '2025-11',
        unreviewedCount: 2,
        groups: [
          {
            id: expect.any(String),
            merchant: 'Amazon',
            category: 'Shopping',
            total: 15.5,
            transactions: [serialized(2, 5.5, '2025-11-06'), serialized(1, 10, '2025-11-05')],
          },
        ],
      },
    });
  });
});

describe('POST mobile report review', () => {
  it('rejects invalid JSON without querying', async () => {
    const response = await postRaw('{');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, error: 'Invalid JSON' });
    expect(fake.calls()).toEqual([]);
  });

  it.each([
    ['0 ids', { ids: [] }],
    ['201 ids', { ids: Array.from({ length: 201 }, (_, n) => rowUuid(n)) }],
    ['a non-UUID id', { ids: [rowUuid(1), 'nope'] }],
    ['an unknown category', { category: 'Travel' }],
    ['an unknown shown category', { shownCategory: 'Travel' }],
  ])('rejects %s without querying', async (_label, overrides) => {
    const response = await post({ ...confirmation, ...overrides });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, error: expect.anything() });
    expect(fake.calls()).toEqual([]);
  });

  it('accepts 200 ids', async () => {
    const response = await post({ ...confirmation, ids: Array.from({ length: 200 }, (_, n) => rowUuid(n)) });

    expect(await response.json()).toEqual({ success: true, response: { updated: 2, skipped: 198 } });
  });

  it('saves a confirmation without refreshing totals or thresholds', async () => {
    const response = await post(confirmation);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, response: { updated: 2, skipped: 0 } });
    expect(fake.rows('syncedTransaction').map((row) => row.categorySource)).toEqual(['user', 'user']);
    expect(upsertCurrentMonthDraftReport).not.toHaveBeenCalled();
    expect(checkThresholdsAndNotify).not.toHaveBeenCalled();
  });

  it('refreshes totals, then checks thresholds, after a change', async () => {
    const response = await post(change);

    expect(await response.json()).toEqual({ success: true, response: { updated: 2, skipped: 0 } });
    expect(storedCategories()).toEqual(['Groceries', 'Groceries']);
    expect(upsertCurrentMonthDraftReport).toHaveBeenCalledExactlyOnceWith('user-1', expect.any(Date));
    expect(checkThresholdsAndNotify).toHaveBeenCalledExactlyOnceWith('user-1', expect.any(Date));
    expect(upsertCurrentMonthDraftReport.mock.invocationCallOrder[0]).toBeLessThan(
      checkThresholdsAndNotify.mock.invocationCallOrder[0]
    );
  });

  it('refreshes nothing when a change updated no rows', async () => {
    const response = await post({ ...change, shownCategory: 'Personal' });

    expect(await response.json()).toEqual({ success: true, response: { updated: 0, skipped: 2 } });
    expect(upsertCurrentMonthDraftReport).not.toHaveBeenCalled();
    expect(checkThresholdsAndNotify).not.toHaveBeenCalled();
  });

  it('still answers 200 when the refresh fails, because the answer is saved', async () => {
    const failure = new Error('refresh failed');
    upsertCurrentMonthDraftReport.mockRejectedValue(failure);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await post(change);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, response: { updated: 2, skipped: 0 } });
    expect(storedCategories()).toEqual(['Groceries', 'Groceries']);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[/api/mobile/reports/[id]/review] post-save refresh failed:',
      failure
    );
  });
});
