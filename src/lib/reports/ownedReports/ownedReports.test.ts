import { beforeEach, describe, expect, it, vi } from 'vitest';

const { reportFindFirst, recurringFindFirst } = vi.hoisted(() => ({
  reportFindFirst: vi.fn(),
  recurringFindFirst: vi.fn(),
}));
vi.mock('@lib/prisma/prismaClient', () => ({
  default: {
    report: { findFirst: reportFindFirst },
    recurringReport: { findFirst: recurringFindFirst },
  },
}));

import { REPORT_TOTAL_KEYS } from './constants';
import { getOwnedRecurringReport } from './getOwnedRecurringReport';
import { getOwnedReport } from './getOwnedReport';

const REPORT_ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const createdAt = new Date('2026-11-01T00:00:00.000Z');

describe.each([
  ['getOwnedReport', getOwnedReport, reportFindFirst],
  ['getOwnedRecurringReport', getOwnedRecurringReport, recurringFindFirst],
])('%s', (_name, load, findFirst) => {
  beforeEach(() => {
    findFirst.mockReset();
  });

  it.each([undefined, '', 'nope', 42, [REPORT_ID, REPORT_ID]])(
    'treats a missing or malformed id (%j) as not found without querying',
    async (id) => {
      expect(await load(id, 'user-1')).toEqual({ success: true, data: null });
      expect(findFirst).not.toHaveBeenCalled();
    }
  );

  it('scopes the lookup by id and userId, and reports a foreign id as not found', async () => {
    findFirst.mockResolvedValue(null);

    expect(await load(REPORT_ID, 'user-1')).toEqual({ success: true, data: null });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: REPORT_ID, userId: 'user-1' } })
    );
  });

  it('separates a failed lookup from not found, without the error text', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    findFirst.mockRejectedValue(new Error('db secret'));

    expect(await load(REPORT_ID, 'user-1')).toEqual({ success: false });
  });
});

describe('getOwnedReport', () => {
  it('returns only the summary fields, with totals in display order', async () => {
    const totals = Object.fromEntries([...REPORT_TOTAL_KEYS].reverse().map((key, i) => [key, i]));
    reportFindFirst.mockResolvedValue({
      id: REPORT_ID,
      userId: 'user-1',
      reportName: 'November 2026',
      reportType: 'MONTHLY',
      status: 'APPROVED',
      month: 11,
      year: 2026,
      createdAt,
      updatedAt: createdAt,
      ...totals,
    });

    const result = await getOwnedReport(REPORT_ID, 'user-1');
    if (!result.success || !result.data) throw new Error('expected a report');

    expect(result.data).not.toHaveProperty('userId');
    expect(result.data.createdAt).toBe('2026-11-01T00:00:00.000Z');
    expect(Object.keys(result.data.totals)).toEqual([...REPORT_TOTAL_KEYS]);
  });
});
