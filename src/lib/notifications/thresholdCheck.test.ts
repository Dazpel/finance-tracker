import { describe, it, expect, vi, beforeEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  expenseThreshold: { findUnique: vi.fn() },
  report: { findFirst: vi.fn() },
  notificationLog: { findMany: vi.fn(), create: vi.fn() },
}));

vi.mock('@lib/prisma/prismaClient', () => ({ default: prismaMock }));
vi.mock('@lib/notifications/notifier', () => ({ getDefaultNotifier: vi.fn() }));

import { levelsCrossed } from './expenseKeys';
import { checkThresholdsAndNotify } from './thresholdCheck';
import type { Notifier } from './notifier';

const NOW = new Date(Date.UTC(2026, 5, 15));

const notifier = () =>
  ({
    channel: 'EMAIL',
    assertReady: vi.fn(),
    dispatch: vi.fn().mockResolvedValue(undefined),
  }) as unknown as Notifier & { dispatch: ReturnType<typeof vi.fn> };

describe('levelsCrossed', () => {
  it('returns nothing for a disabled (<= 0) limit', () => {
    expect(levelsCrossed(500, 0)).toEqual([]);
  });

  it('returns levels in fire order', () => {
    expect(levelsCrossed(69, 100)).toEqual([]);
    expect(levelsCrossed(70, 100)).toEqual(['WARNING_70']);
    expect(levelsCrossed(100, 100)).toEqual(['WARNING_70', 'REACHED_100']);
    expect(levelsCrossed(101, 100)).toEqual(['WARNING_70', 'REACHED_100', 'EXCEEDED']);
  });
});

describe('checkThresholdsAndNotify', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.notificationLog.findMany.mockResolvedValue([]);
    prismaMock.notificationLog.create.mockResolvedValue({});
    prismaMock.expenseThreshold.findUnique.mockResolvedValue({ groceries: 100, car: 0 });
  });

  it('is a no-op without a current-month report', async () => {
    prismaMock.report.findFirst.mockResolvedValue(null);
    const n = notifier();

    expect(await checkThresholdsAndNotify('user-1', NOW, n)).toEqual({ fired: [] });
    expect(n.dispatch).not.toHaveBeenCalled();
  });

  it('logs every newly crossed level but dispatches only the highest per category', async () => {
    prismaMock.report.findFirst.mockResolvedValue({ groceries: 120, car: 999 });
    const n = notifier();

    const { fired } = await checkThresholdsAndNotify('user-1', NOW, n);

    expect(prismaMock.notificationLog.create).toHaveBeenCalledTimes(3);
    expect(fired).toEqual([
      { category: 'Groceries', level: 'EXCEEDED', spent: 120, limit: 100, monthKey: expect.any(String) },
    ]);
    expect(n.dispatch).toHaveBeenCalledWith('user-1', fired);
  });

  it('skips levels already logged this month', async () => {
    prismaMock.report.findFirst.mockResolvedValue({ groceries: 80 });
    prismaMock.notificationLog.findMany.mockResolvedValue([{ category: 'Groceries', level: 'WARNING_70' }]);
    const n = notifier();

    expect(await checkThresholdsAndNotify('user-1', NOW, n)).toEqual({ fired: [] });
    expect(prismaMock.notificationLog.create).not.toHaveBeenCalled();
  });

  it('writes nothing in dry-run mode', async () => {
    prismaMock.report.findFirst.mockResolvedValue({ groceries: 100 });

    const { fired } = await checkThresholdsAndNotify('user-1', NOW, notifier(), { dryRun: true });

    expect(fired.map((a) => a.level)).toEqual(['REACHED_100']);
    expect(prismaMock.notificationLog.create).not.toHaveBeenCalled();
  });
});
