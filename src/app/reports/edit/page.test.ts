import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const { getOwnedReport, getTransactions } = vi.hoisted(() => ({
  getOwnedReport: vi.fn(),
  getTransactions: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('@components/LoadError/PageLoadError', () => ({ default: () => null }));
vi.mock('@components/PageLoader/PageLoader', () => ({ default: () => null }));
vi.mock('@components/Unauthorized/Unauthorized', () => ({ default: () => null }));
vi.mock('./EditReportPage', () => ({ default: () => null }));
vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({
  getAuthorizedSessionUser: async () => ({ id: 'user-1', email: 'me@example.com' }),
}));
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));
vi.mock('@lib/prisma/prismaFunctions', () => ({ getTransactions }));
vi.mock('@lib/reports/ownedReports/getOwnedReport', () => ({ getOwnedReport }));

import Page from './page';

type Loader = ReactElement<object, (props: object) => Promise<ReactElement>>;

// Page is a Suspense boundary around the async loader; run the loader itself.
const load = () => {
  const searchParams = Promise.resolve({ reportId: 'report-1' });
  const { children } = Page({ searchParams }).props as { children: Loader };
  return children.type(children.props);
};

describe('edit report page', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getTransactions.mockResolvedValue({ success: true, data: { transactions: [] } });
  });

  it('is not found for an annual report', async () => {
    getOwnedReport.mockResolvedValue({ success: true, data: { id: 'report-1', reportType: 'ANNUAL' } });

    await expect(load()).rejects.toThrow('NOT_FOUND');
    expect(getTransactions).not.toHaveBeenCalled();
  });

  it('opens for a monthly report', async () => {
    getOwnedReport.mockResolvedValue({ success: true, data: { id: 'report-1', reportType: 'MONTHLY' } });

    await expect(load()).resolves.toBeTruthy();
    expect(getTransactions).toHaveBeenCalledWith({}, 'user-1', 'MONTHLY', 'report-1');
  });
});
