import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@generated/prisma/client';
import { createFakePrisma } from '@lib/reports/testing/fakePrisma';
import { REPORT_ID, reportRow, syncedRow, USER_ID } from '@lib/reports/testing/fixtures';
import type { LoadedReport, ReportTransactionInput } from '@lib/validation/reportSchemas';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));
vi.mock('@lib/plaid/details/cleanup', () => ({ deleteUnreferencedDetails: async () => undefined }));

import { updateReport } from './prismaFunctions';

const fake = createFakePrisma();
const user = { id: USER_ID, email: 'me@example.com' };
const CONFLICT = {
  success: false,
  error: 'This report changed since it was opened. Reload the page and try again.',
  status: 409,
  code: 'REPORT_CHANGED',
};

const pageRow = (n: number, overrides: Partial<ReportTransactionInput> = {}): ReportTransactionInput => ({
  transaction_id: `tx-${n}`,
  account_id: 'acc-1',
  name: `Store ${n}`,
  amount: 10,
  date: '2025-11-05',
  category: ['Shopping'],
  ...overrides,
});

const report = () => fake.rows('report')[0];
const synced = (n: number) => fake.rows('syncedTransaction').find((r) => r.id === `row-${n}`)!;

// What the page got: the report at this moment and the given rows.
const load = (rows: ReportTransactionInput[]): LoadedReport => ({
  status: report().status as LoadedReport['status'],
  updatedAt: (report().updatedAt as Date).toISOString(),
  rows,
});

const save = (transactions: ReportTransactionInput[], loaded: LoadedReport | null, reportName = 'Renamed') =>
  updateReport(fake.client as unknown as PrismaClient, transactions, REPORT_ID, reportName, user.email, loaded);

describe('updateReport on an open month', () => {
  beforeEach(() => {
    fake.reset({
      user: [user],
      report: [reportRow()],
      syncedTransaction: [syncedRow(1), syncedRow(2), syncedRow(3)],
    });
  });

  it('writes only the field the user edited and computes totals from live rows', async () => {
    const loaded = load([pageRow(1), pageRow(2)]);
    // Meanwhile: a sync and the AI changed the row the user is editing.
    Object.assign(synced(1), { amount: 12, userCategoryOverride: 'Car' });

    expect(await save([pageRow(1, { notes: 'Split' }), pageRow(2)], loaded)).toEqual({ success: true });

    expect(synced(1)).toEqual(
      syncedRow(1, { amount: 12, userCategoryOverride: 'Car', notes: 'Split' })
    );
    expect(report()).toMatchObject({ reportName: 'Renamed', car: 12, shopping: 20, total: -32 });
  });

  it('never turns a background category change into a correction', async () => {
    fake.rows('syncedTransaction').push(syncedRow(4, { name: 'Store 1' }));
    const loaded = load([1, 2, 3, 4].map((n) => pageRow(n)));
    Object.assign(synced(1), { userCategoryOverride: 'Groceries' });

    await save([1, 2, 3, 4].map((n) => pageRow(n)), loaded);

    expect(synced(1)).toEqual(syncedRow(1, { userCategoryOverride: 'Groceries' }));
    expect(synced(4)).toEqual(syncedRow(4, { name: 'Store 1' }));
  });

  it('propagates a real correction in the same transaction, so the totals include it', async () => {
    fake.reset({
      user: [user],
      report: [reportRow()],
      syncedTransaction: [
        syncedRow(1, { name: 'Corner Bakery' }),
        syncedRow(2, { name: 'Corner Bakery' }),
        syncedRow(3, { name: 'Corner Bakery', categorySource: 'user' }),
      ],
    });

    await save([pageRow(1, { category: ['groceries'] }), pageRow(2), pageRow(3)], load([1, 2, 3].map((n) => pageRow(n))));

    expect(synced(1)).toMatchObject({ userCategoryOverride: 'Groceries', categorySource: 'user' });
    expect(synced(2)).toMatchObject({ userCategoryOverride: 'Groceries', categorySource: 'lookup' });
    expect(synced(3)).toMatchObject({ userCategoryOverride: 'Shopping', categorySource: 'user' });
    expect(report()).toMatchObject({ groceries: 20, shopping: 10 });
  });

  it('removes a loaded row and keeps one that was synced while the page was open', async () => {
    await save([pageRow(1)], load([pageRow(1), pageRow(2)]));

    expect([1, 2, 3].map((n) => synced(n).userSoftDeleted)).toEqual([false, true, false]);
    expect(report().total).toBe(-20);
  });

  it('cannot reach rows of another user or month through the loaded list', async () => {
    const foreign = syncedRow(8, { userId: 'user-2' });
    const otherMonth = syncedRow(9, { date: '2025-10-05' });
    fake.rows('syncedTransaction').push(foreign, otherMonth);
    const forged = [pageRow(1), pageRow(8), pageRow(9)];

    await save([pageRow(1), pageRow(8, { amount: 1 })], load(forged));

    expect(synced(8)).toEqual(syncedRow(8, { userId: 'user-2' }));
    expect(synced(9)).toEqual(syncedRow(9, { date: '2025-10-05' }));
  });

  it('does not treat the end of the grace window or a sync as a conflict', async () => {
    Object.assign(report(), { status: 'DRAFT' });
    const loaded = load([pageRow(1)]);
    Object.assign(report(), { status: 'PENDING_APPROVAL', updatedAt: new Date('2025-12-09T00:00:00.000Z') });

    expect(await save([pageRow(1)], loaded)).toEqual({ success: true });
    expect(report().status).toBe('PENDING_APPROVAL');
  });

  it.each([
    ['while editing', (approve: () => void) => approve()],
    ['between the check and the write', (approve: () => void) => fake.onBeforeTransaction(approve)],
  ])('writes nothing when the report was approved %s', async (_label, schedule) => {
    const loaded = load([pageRow(1), pageRow(2)]);
    schedule(() => Object.assign(report(), { status: 'APPROVED' }));

    expect(await save([pageRow(1, { amount: 1 })], loaded)).toEqual(CONFLICT);
    expect(report().reportName).toBe('November 2025');
    expect(fake.rows('syncedTransaction')).toEqual([syncedRow(1), syncedRow(2), syncedRow(3)]);
    expect(fake.rows('transaction')).toEqual([]);
  });

  it('refuses to zero a report whose rows are all gone, and rolls back', async () => {
    const before = reportRow({ total: -30 });
    fake.reset({ user: [user], report: [before] });

    expect(await save([pageRow(1)], load([pageRow(1)]))).toEqual(CONFLICT);
    expect(report()).toEqual(before);
  });

  it('asks to reload when the page did not say what it loaded', async () => {
    expect(await save([pageRow(1)], null)).toEqual(CONFLICT);
    expect(fake.calls()).not.toContain('BEGIN');
  });

  it('locks the report before it touches a row', async () => {
    await save([pageRow(1, { amount: 3 })], load([pageRow(1)]));
    const calls = fake.calls();
    expect(calls[calls.indexOf('BEGIN') + 1]).toBe('report.updateMany');
  });
});

describe('updateReport on an approved month', () => {
  const frozen = (n: number) => ({ ...pageRow(n), id: `frozen-${n}`, userId: USER_ID, reportId: REPORT_ID, notes: null });

  beforeEach(() => {
    fake.reset({ user: [user], report: [reportRow({ status: 'APPROVED' })], transaction: [frozen(1), frozen(2)] });
  });

  it('replaces the frozen rows and recomputes the totals', async () => {
    expect(await save([pageRow(1, { amount: 4 })], load([pageRow(1), pageRow(2)]))).toEqual({ success: true });

    expect(fake.rows('transaction')).toMatchObject([
      { transaction_id: 'tx-1', amount: 4, userId: USER_ID, reportId: REPORT_ID },
    ]);
    expect(report()).toMatchObject({ reportName: 'Renamed', status: 'APPROVED', shopping: 4, total: -4 });
  });

  it('refuses a second save from the same loaded version', async () => {
    const loaded = load([pageRow(1), pageRow(2)]);
    await save([pageRow(1)], loaded);
    expect(await save([pageRow(1), pageRow(2)], loaded)).toEqual(CONFLICT);
    expect(fake.rows('transaction')).toHaveLength(1);
  });

  it.each([
    ['before the check', (edit: () => void) => edit()],
    ['between the check and the write', (edit: () => void) => fake.onBeforeTransaction(edit)],
  ])('keeps a mobile edit that landed %s', async (_label, schedule) => {
    const loaded = load([pageRow(1), pageRow(2)]);
    schedule(() => {
      Object.assign(fake.rows('transaction')[0], { amount: 99 });
      Object.assign(report(), { updatedAt: new Date('2025-12-08T10:20:30.121Z') });
    });

    expect(await save([pageRow(1), pageRow(2)], loaded)).toEqual(CONFLICT);
    expect(fake.rows('transaction')).toEqual([{ ...frozen(1), amount: 99 }, frozen(2)]);
  });

  it('refuses a page that loaded the report as approved when it is open now', async () => {
    const loaded = load([pageRow(1)]);
    Object.assign(report(), { status: 'PENDING_APPROVAL' });
    expect(await save([pageRow(1)], loaded)).toEqual(CONFLICT);
  });
});

describe('updateReport on a report that cannot be edited', () => {
  const loaded: LoadedReport = { status: 'APPROVED', updatedAt: '2025-12-08T10:20:30.120Z', rows: [] };

  it.each([
    ['an annual report', { reportType: 'ANNUAL' }, 'Annual reports cannot be edited', 400],
    ["another user's report", { userId: 'user-2' }, 'Report not found', 404],
  ])('rejects %s before anything is written', async (_label, overrides, error, status) => {
    const before = reportRow({ status: 'APPROVED', ...overrides });
    fake.reset({ user: [user], report: [before] });

    expect(await save([pageRow(1)], loaded)).toEqual({ success: false, error, status });
    expect(report()).toEqual(before);
  });
});
