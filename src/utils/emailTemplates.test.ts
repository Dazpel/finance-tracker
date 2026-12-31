import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import { sendWeeklyReportEmail } from './emailTemplates';

const KEY = 'weekly-report/user-1/2026-12-31';

const sendReport = () => sendWeeklyReportEmail('to@example.com', [], 10, 100, 'July 2026', KEY);

describe('sendWeeklyReportEmail', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test');
    vi.stubEnv('EMAIL_FROM', 'from@example.com');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    send.mockReset().mockResolvedValue({ error: null });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('shows net refunds as money in and spending without a sign', async () => {
    await sendWeeklyReportEmail(
      'to@example.com',
      [
        { name: 'groceries', spending: 1200.5 },
        { name: 'shopping', spending: -20 },
      ],
      -4.22,
      100,
      'July 2026',
      KEY
    );

    expect(send.mock.calls[0][0].react.props).toMatchObject({
      expensesFormatted: '+$4.22',
      revenueFormatted: '$100.00',
      categories: [
        { name: 'groceries', amountFormatted: '$1,200.50' },
        { name: 'shopping', amountFormatted: '+$20.00' },
      ],
    });
  });

  it('passes the idempotency key to Resend', async () => {
    expect(await sendReport()).toBe(true);
    expect(send.mock.calls[0][1]).toEqual({ idempotencyKey: KEY });
  });

  it.each(['invalid_idempotent_request', 'concurrent_idempotent_requests'])(
    'treats an already sent email as success (%s)',
    async (name) => {
      send.mockResolvedValue({ error: { name } });
      expect(await sendReport()).toBe(true);
      expect(console.error).not.toHaveBeenCalled();
    }
  );

  it('reports a failed send when Resend returns an error', async () => {
    send.mockResolvedValue({ error: { name: 'rate_limit_exceeded' } });
    expect(await sendReport()).toBe(false);
  });

  it('reports a failed send when the request rejects', async () => {
    send.mockRejectedValue(new Error('network'));
    expect(await sendReport()).toBe(false);
  });

  it.each(['RESEND_API_KEY', 'EMAIL_FROM'])('reports a failed send without %s', async (name) => {
    vi.stubEnv(name, '');
    expect(await sendReport()).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
