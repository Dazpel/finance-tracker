import { beforeEach, describe, expect, it, vi } from 'vitest';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import { sendWeeklyReportEmail } from './emailTemplates';

describe('sendWeeklyReportEmail', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test');
    vi.stubEnv('EMAIL_FROM', 'from@example.com');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    send.mockReset().mockResolvedValue({ error: null });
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
      'July 2026'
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
});
