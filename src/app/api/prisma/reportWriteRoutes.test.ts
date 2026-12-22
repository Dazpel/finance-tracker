import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAuthorizedSessionUser: vi.fn(),
  createReport: vi.fn(),
  updateReport: vi.fn(),
  createRecurringReport: vi.fn(),
}));

vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({
  getAuthorizedSessionUser: mocks.getAuthorizedSessionUser,
}));
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));
vi.mock('@lib/prisma/prismaFunctions', () => ({
  createReport: mocks.createReport,
  updateReport: mocks.updateReport,
  createRecurringReport: mocks.createRecurringReport,
}));
vi.mock('@lib/notifications/thresholdCheck', () => ({ checkThresholdsAndNotify: vi.fn() }));

import { POST as createRecurring } from './recurringReports/create/route';
import { POST as create } from './reports/create/route';
import { POST as update } from './reports/update/route';

const row = { transaction_id: 'tx-1', account_id: 'acc-1', name: 'Store', amount: 5, date: '2026-12-05' };
const recurringRow = {
  account_id: 'acc-1',
  stream_id: 'stream-1',
  description: 'Rent',
  amount: 5,
  last_date: '2024-01-01',
  frequency: 'MONTHLY',
};
const createBody = { reportName: 'December', transactions: [row] };
const updateBody = { ...createBody, reportId: '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10' };
const recurringBody = {
  reportName: 'December',
  reportData: { inflowTransactions: [], outflowTransactions: [recurringRow] },
};

const request = (body: unknown) =>
  new Request('http://localhost/', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAuthorizedSessionUser.mockResolvedValue({ id: 'user-1', email: 'me@example.com' });
});

describe.each([
  ['reports/create', create, mocks.createReport, createBody],
  ['reports/update', update, mocks.updateReport, updateBody],
  ['recurringReports/create', createRecurring, mocks.createRecurringReport, recurringBody],
])('POST %s', (_name, POST, write, validBody) => {
  it('saves a valid body', async () => {
    write.mockResolvedValue({ success: true });

    const response = await POST(request(validBody));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(write).toHaveBeenCalledOnce();
  });

  it.each([
    ['malformed JSON', '{'],
    ['null', null],
    ['missing rows', { ...validBody, transactions: undefined, reportData: undefined }],
    ['a missing name', { ...validBody, reportName: undefined }],
  ])('answers 400 with a fixed message for %s', async (_label, body) => {
    const response = await POST(request(body));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, error: 'Invalid report data' });
    expect(write).not.toHaveBeenCalled();
  });

  it('answers 401 before reading the body', async () => {
    mocks.getAuthorizedSessionUser.mockResolvedValue(null);

    expect((await POST(request('{'))).status).toBe(401);
    expect(write).not.toHaveBeenCalled();
  });
});

describe('POST reports/update', () => {
  it('passes on the 400 for an annual report', async () => {
    mocks.updateReport.mockResolvedValue({ success: false, error: 'Annual reports cannot be edited', status: 400 });

    const response = await update(request(updateBody));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, error: 'Annual reports cannot be edited' });
  });

  it('passes on a conflict with its code', async () => {
    mocks.updateReport.mockResolvedValue({ success: false, error: 'Changed', status: 409, code: 'REPORT_CHANGED' });

    const response = await update(request(updateBody));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ success: false, error: 'Changed', code: 'REPORT_CHANGED' });
  });

  it('answers 400 for a malformed baseline and passes on a missing one as null', async () => {
    expect((await update(request({ ...updateBody, loaded: { status: 'OPEN' } }))).status).toBe(400);
    expect(mocks.updateReport).not.toHaveBeenCalled();

    mocks.updateReport.mockResolvedValue({ success: true });
    await update(request(updateBody));
    expect(mocks.updateReport.mock.calls[0].at(-1)).toBeNull();
  });
});
