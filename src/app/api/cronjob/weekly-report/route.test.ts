import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, findFirst, sendWeeklyReportEmail } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  sendWeeklyReportEmail: vi.fn(),
}));

vi.mock('@lib/prisma/prismaClient', () => ({ default: { user: { findMany }, report: { findFirst } } }));
vi.mock('utils/emailTemplates', () => ({ sendWeeklyReportEmail }));
vi.mock('utils/functions', () => ({ formatToDefaultCategories: () => [] }));

import { POST } from './route';

const post = () =>
  POST(new Request('http://localhost/api', { method: 'POST', headers: { Authorization: 'Bearer cron' } }));

const users = [
  { id: 'user-1', email: 'one@example.com' },
  { id: 'user-2', email: 'two@example.com' },
];

describe('weekly-report cron', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    // Still the previous day in the Americas, so a key built from the local date fails there.
    vi.setSystemTime(new Date('2026-12-31T00:30:00Z'));
    vi.stubEnv('CRON_SECRET', 'cron');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    findMany.mockResolvedValue(users);
    findFirst.mockResolvedValue({ expenses: -10, revenue: 100 });
    sendWeeklyReportEmail.mockResolvedValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns 200 with the count when every email is sent', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 2, failed: 0 });
  });

  it('keys each email by user and UTC date', async () => {
    await post();
    expect(sendWeeklyReportEmail.mock.calls.map((call) => call[5])).toEqual([
      'weekly-report/user-1/2026-12-31',
      'weekly-report/user-2/2026-12-31',
    ]);
  });

  it('still emails the next user after a failure, then returns 500', async () => {
    sendWeeklyReportEmail.mockResolvedValueOnce(false);
    const res = await post();
    expect(sendWeeklyReportEmail).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ sent: 1, failed: 1 });
  });

  it('counts a user without a report as neither sent nor failed', async () => {
    findFirst.mockResolvedValueOnce(null);
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1, failed: 0 });
  });

  it('returns zero counts when there are no users', async () => {
    findMany.mockResolvedValue([]);
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0, failed: 0 });
  });
});
