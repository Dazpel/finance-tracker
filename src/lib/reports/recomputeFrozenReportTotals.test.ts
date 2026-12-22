import { describe, it, expect, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { recomputeFrozenReportTotals } from './recomputeFrozenReportTotals';

const mockClient = (rows: Array<{ amount: number; category: string[] }>) => {
  const update = vi.fn().mockResolvedValue({});
  const findMany = vi.fn().mockResolvedValue(rows);
  const client = { transaction: { findMany }, report: { update } };
  return { client, findMany, update };
};

describe('recomputeFrozenReportTotals', () => {
  it('reads only the report rows and writes recomputed totals to that report', async () => {
    const { client, findMany, update } = mockClient([
      { amount: 40, category: ['food & drink'] },
      { amount: 10.1, category: ['Food and Drink'] },
      { amount: 5, category: [] },
      { amount: -2000, category: ['revenue'] },
    ]);

    await recomputeFrozenReportTotals('report-1', client as never);

    expect(findMany).toHaveBeenCalledWith({
      where: { reportId: 'report-1' },
      select: { amount: true, category: true },
    });
    const { where, data } = update.mock.calls[0][0];
    expect(where).toEqual({ id: 'report-1' });
    expect(data.foodAndDrink).toBeCloseTo(50.1);
    expect(data.others).toBe(5);
    expect(data.revenue).toBe(2000);
    expect(data.expenses).toBe(-55.1);
    expect(data.total).toBe(1944.9);
  });

  it('writes zeros when the report has no rows', async () => {
    const { client, update } = mockClient([]);

    await recomputeFrozenReportTotals('report-2', client as never);

    const { data } = update.mock.calls[0][0];
    expect(data.total).toBe(0);
    expect(data.revenue).toBe(0);
  });
});
