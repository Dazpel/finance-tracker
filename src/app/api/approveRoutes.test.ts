import { beforeEach, describe, expect, it, vi } from 'vitest';

const { approveReport } = vi.hoisted(() => ({ approveReport: vi.fn() }));

vi.mock('@lib/reports/approveReport', () => ({ approveReport }));
vi.mock('@lib/auth/requireMobileUser', () => ({
  requireMobileUser: async () => ({ ok: true, user: { id: 'user-1' } }),
}));
vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({
  getAuthorizedSessionUser: async () => ({ id: 'user-1' }),
}));

import { POST as approveMobile } from './mobile/reports/[id]/approve/route';
import { POST as approveWeb } from './prisma/reports/[id]/approve/route';

const ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const displayedTotals = { revenue: 10, expenses: -4, total: 6 };

describe.each([
  ['web', approveWeb],
  ['mobile', approveMobile],
])('POST %s approve', (_name, POST) => {
  const post = (body?: string) =>
    POST(new Request('http://localhost/', { method: 'POST', body }), { params: Promise.resolve({ id: ID }) });

  beforeEach(() => {
    vi.clearAllMocks();
    approveReport.mockResolvedValue({
      ok: true,
      report: { id: ID, status: 'APPROVED', approvedAt: new Date(0) },
      transactionsAdded: 1,
    });
  });

  it('works without a body, as installed mobile builds send it', async () => {
    expect((await post()).status).toBe(200);
    expect(approveReport).toHaveBeenCalledWith({ userId: 'user-1', reportId: ID, displayedTotals: undefined });
  });

  it('passes on the displayed totals', async () => {
    await post(JSON.stringify({ displayedTotals }));
    expect(approveReport).toHaveBeenCalledWith({ userId: 'user-1', reportId: ID, displayedTotals });
  });

  it.each(['{', '[]', '{"displayedTotals":{"total":"6"}}'])('answers 400 for %s', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(approveReport).not.toHaveBeenCalled();
  });

  it('answers 409 with the code', async () => {
    approveReport.mockResolvedValue({ ok: false, message: 'Changed', httpStatus: 409, code: 'TOTALS_CHANGED' });

    const response = await post();

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'Changed', code: 'TOTALS_CHANGED' });
  });
});
