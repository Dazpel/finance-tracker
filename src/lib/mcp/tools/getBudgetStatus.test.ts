import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyMcpToken, findReport, findThresholds, write } = vi.hoisted(() => ({
  verifyMcpToken: vi.fn(),
  findReport: vi.fn(),
  findThresholds: vi.fn(),
  write: vi.fn(),
}));

vi.mock('@lib/auth/requireMcpUser', () => ({ verifyMcpToken }));
vi.mock('@lib/prisma/prismaClient', () => {
  const writes = Object.fromEntries(
    ['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany'].map((name) => [name, write])
  );
  return {
    default: {
      report: { ...writes, findFirst: findReport },
      expenseThreshold: { ...writes, findUnique: findThresholds },
    },
  };
});

import { authInfoFor } from '@lib/mcp/testing/fixtures';
import { callTool, listTool } from '@lib/mcp/testing/mcpClient';
import { spyOnToolLogs } from '@lib/mcp/testing/toolLogs';
import { EXPENSE_KEY_TO_DISPLAY, EXPENSE_KEYS, type ExpenseKey } from '@lib/notifications/expenseKeys';

type Amounts = Partial<Record<ExpenseKey, number>>;
type BudgetCategory = { category: string; spent: number | null; threshold: number | null };

const amounts = (overrides: Amounts = {}) => ({
  ...Object.fromEntries(EXPENSE_KEYS.map((key) => [key, 0])),
  ...overrides,
});
const reportWith = (overrides?: Amounts, status = 'DRAFT') => ({ ...amounts(overrides), status });

const budget = (args: object = {}, token?: string) => callTool('get_budget_status', args, token);
const groceriesOf = ({ structuredContent }: { structuredContent: { categories: BudgetCategory[] } }) =>
  structuredContent.categories.find(({ category }) => category === 'Groceries');

let logs: ReturnType<typeof spyOnToolLogs>;

beforeEach(() => {
  // Only the date is faked, so the request itself still runs on real timers.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
  logs = spyOnToolLogs();
  verifyMcpToken.mockReset().mockImplementation(async (_req: Request, token: string) => authInfoFor(token));
  findReport.mockReset().mockResolvedValue(reportWith());
  findThresholds.mockReset().mockResolvedValue(amounts());
  write.mockReset();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
  expect(write).not.toHaveBeenCalled();
});

describe('get_budget_status', () => {
  it('is listed as a read-only tool whose only input is an optional month', async () => {
    const tool = await listTool('get_budget_status');

    expect(tool).toMatchObject({
      title: expect.any(String),
      annotations: { readOnlyHint: true, openWorldHint: false },
      outputSchema: { type: 'object' },
    });
    expect(tool.description.length).toBeLessThanOrEqual(500);
    expect(tool.description).toContain('get_spending_summary');
    expect(tool.description).toContain('stored totals as of the last sync');
    expect(tool.description).toContain('can briefly count a just-posted charge twice');
    expect(tool.description).toMatch(/Always pass month .*the default is the current month in UTC/);
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['month']);
    expect(tool.inputSchema.required ?? []).toEqual([]);
  });

  it('returns every expense category in order, as structured content and as text', async () => {
    findReport.mockResolvedValue(reportWith({ groceries: 120.5 }, 'PENDING_APPROVAL'));
    findThresholds.mockResolvedValue(amounts({ groceries: 400 }));
    const result = await budget();

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      month: '2026-12',
      report_status: 'PENDING_APPROVAL',
      categories: EXPENSE_KEYS.map((key) =>
        key === 'groceries'
          ? { category: 'Groceries', spent: 120.5, threshold: 400, remaining: 279.5, status: 'under' }
          : { category: EXPENSE_KEY_TO_DISPLAY[key], spent: 0, threshold: null, remaining: null, status: 'no_limit' }
      ),
    });
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  });

  it.each([
    ['the last moment of a UTC month', '2026-11-30T23:59:59Z', '2026-11', 11, 2026],
    ['the first moment of a UTC month', '2027-01-01T00:00:00Z', '2027-01', 1, 2027],
  ])('uses the current month by default at %s', async (_, now, monthKey, month, year) => {
    vi.setSystemTime(new Date(now));

    expect((await budget()).structuredContent.month).toBe(monthKey);
    expect(findReport.mock.lastCall?.[0].where).toMatchObject({ month, year });
  });

  it("reads only the category columns of the given month's auto-maintained report and of the thresholds", async () => {
    const columns = Object.fromEntries(EXPENSE_KEYS.map((key) => [key, true]));

    expect((await budget({ month: '2026-03' })).structuredContent.month).toBe('2026-03');
    expect(findReport.mock.calls).toEqual([
      [
        {
          where: { userId: 'user-1', month: 3, year: 2026, reportType: 'MONTHLY', autoMaintainedAt: { not: null } },
          select: { ...columns, status: true },
        },
      ],
    ]);
    expect(findThresholds.mock.calls).toEqual([[{ where: { userId: 'user-1' }, select: columns }]]);
  });

  it.each([
    ['with limits', amounts({ groceries: 400 }), 400],
    ['without a thresholds row', null, null],
  ])('says it has no data, not zero spending, for a month without a report, %s', async (_, thresholds, groceries) => {
    findReport.mockResolvedValue(null);
    findThresholds.mockResolvedValue(thresholds);
    const result = await budget({ month: '2030-01' });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      month: '2030-01',
      report_status: null,
      categories: EXPENSE_KEYS.map((key) => ({
        category: EXPENSE_KEY_TO_DISPLAY[key],
        spent: null,
        threshold: key === 'groceries' ? groceries : null,
        remaining: null,
        status: 'no_data',
      })),
    });
  });

  it('reports zero spending when the report itself holds zeros', async () => {
    findThresholds.mockResolvedValue(amounts({ groceries: 400 }));
    const result = await budget();

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.categories).toEqual(
      EXPENSE_KEYS.map((key) => ({
        category: EXPENSE_KEY_TO_DISPLAY[key],
        spent: 0,
        ...(key === 'groceries'
          ? { threshold: 400, remaining: 400, status: 'under' }
          : { threshold: null, remaining: null, status: 'no_limit' }),
      }))
    );
  });

  it('reports no limits for a user without a thresholds row', async () => {
    findThresholds.mockResolvedValue(null);
    findReport.mockResolvedValue(reportWith({ groceries: 50 }));
    const result = await budget();

    expect(result.structuredContent.categories).toHaveLength(EXPENSE_KEYS.length);
    for (const row of result.structuredContent.categories) {
      expect(row).toMatchObject({ threshold: null, remaining: null, status: 'no_limit' });
    }
    expect(groceriesOf(result)).toMatchObject({ spent: 50 });
  });

  it.each([
    ['over', 450.25, 400, { spent: 450.25, threshold: 400, remaining: -50.25, status: 'over' }],
    ['under', 399.99, 400, { spent: 399.99, threshold: 400, remaining: 0.01, status: 'under' }],
    ['exactly at the limit', 400, 400, { spent: 400, threshold: 400, remaining: 0, status: 'under' }],
    ['at the limit but for float dust', 0.1 + 0.2, 0.3, { spent: 0.3, threshold: 0.3, remaining: 0, status: 'under' }],
    ['a net refund', -20, 400, { spent: -20, threshold: 400, remaining: 420, status: 'under' }],
    ['a limit of 0', 50, 0, { spent: 50, threshold: null, remaining: null, status: 'no_limit' }],
    ['a negative limit', 50, -5, { spent: 50, threshold: null, remaining: null, status: 'no_limit' }],
  ])('compares spending with the limit: %s', async (_, spent, threshold, expected) => {
    findReport.mockResolvedValue(reportWith({ groceries: spent }));
    findThresholds.mockResolvedValue(amounts({ groceries: threshold }));

    expect(groceriesOf(await budget())).toEqual({ category: 'Groceries', ...expected });
  });

  it.each(['2026-13', '2026-00', '2026-1', '2026-01-01', 'abc', ''])('refuses the month "%s"', async (month) => {
    const result = await budget({ month });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Must be a real month written as YYYY-MM');
    expect(findReport).not.toHaveBeenCalled();
    expect(findThresholds).not.toHaveBeenCalled();
  });

  it('returns only the data of the token user', async () => {
    const spent: Record<string, number> = { 'user-1': 11, 'user-2': 22 };
    const limits: Record<string, number> = { 'user-1': 100, 'user-2': 200 };
    findReport.mockImplementation(async ({ where }) => reportWith({ groceries: spent[where.userId] }));
    findThresholds.mockImplementation(async ({ where }) => amounts({ groceries: limits[where.userId] }));

    for (const userId of ['user-1', 'user-2']) {
      const result = await budget({ user_id: 'someone-else' }, userId);

      expect(findReport.mock.lastCall?.[0].where.userId).toBe(userId);
      expect(findThresholds.mock.lastCall?.[0].where).toEqual({ userId });
      expect(groceriesOf(result)).toMatchObject({ spent: spent[userId], threshold: limits[userId] });
    }
  });

  it('logs one line with the number of categories it returned', async () => {
    await budget();

    expect(logs.errorLines()).toEqual([]);
    expect(logs.infoLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'mcp_tool_call',
        tool: 'get_budget_status',
        userId: 'user-1',
        clientId: 'client-1',
        rowCount: EXPENSE_KEYS.length,
        durationMs: expect.any(Number),
        ok: true,
      },
    ]);
  });

  it.each([
    ['report', findReport],
    ['thresholds', findThresholds],
  ])('hides the cause when loading the %s fails', async (_, query) => {
    query.mockRejectedValue(new Error('database down at db.internal'));

    expect(await budget()).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Could not load your data. Please try again.' }],
    });
    expect(logs.infoLines()).toEqual([]);
    expect(logs.errorLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'mcp_tool_call',
        tool: 'get_budget_status',
        userId: 'user-1',
        clientId: 'client-1',
        rowCount: 0,
        durationMs: expect.any(Number),
        ok: false,
        reason: 'error',
        errorName: 'Error',
      },
    ]);
  });
});
