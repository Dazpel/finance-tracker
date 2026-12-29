import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyMcpToken, getEffectiveSpending } = vi.hoisted(() => ({
  verifyMcpToken: vi.fn(),
  getEffectiveSpending: vi.fn(),
}));

vi.mock('@lib/auth/requireMcpUser', () => ({ verifyMcpToken }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));
vi.mock('@lib/spending/getEffectiveSpending', () => ({ getEffectiveSpending }));

import { authInfoFor, effectiveRow, spendingOf } from '@lib/mcp/testing/fixtures';
import { callTool, listTool } from '@lib/mcp/testing/mcpClient';
import { spyOnToolLogs } from '@lib/mcp/testing/toolLogs';

const RANGE = { start_date: '2026-11-01', end_date: '2026-11-30' };
const summarize = (args: object = {}, token?: string) =>
  callTool('get_spending_summary', { ...RANGE, ...args }, token);

const merchants = (count: number) =>
  Array.from({ length: count }, (_, i) => effectiveRow(i, { merchant: `Shop ${i}`, amount: 100 - i }));

let logs: ReturnType<typeof spyOnToolLogs>;

beforeEach(() => {
  logs = spyOnToolLogs();
  verifyMcpToken.mockReset().mockImplementation(async (_req: Request, token: string) => authInfoFor(token));
  getEffectiveSpending.mockReset().mockResolvedValue(spendingOf());
});

afterEach(() => logs.restore());

describe('get_spending_summary', () => {
  it('is listed as a read-only tool that cannot be asked about another user', async () => {
    const tool = await listTool('get_spending_summary');

    expect(tool).toMatchObject({
      title: expect.any(String),
      annotations: { readOnlyHint: true, openWorldHint: false },
      outputSchema: { type: 'object' },
    });
    expect(tool.description.length).toBeLessThanOrEqual(500);
    expect(Object.keys(tool.inputSchema.properties).sort()).toEqual(['end_date', 'group_by', 'start_date', 'top_n']);
    expect(tool.inputSchema.required.sort()).toEqual(['end_date', 'start_date']);
  });

  it('returns totals and groups, and echoes the range', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([
      effectiveRow(1, { amount: 40 }),
      effectiveRow(2, { amount: -15 }),
      effectiveRow(3, { category: 'Car', amount: 60 }),
      effectiveRow(4, { category: 'Revenue', amount: -1000 }),
    ]));
    const result = await summarize();

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      ...RANGE,
      group_by: 'category',
      expenses: 85,
      income: 1000,
      groups: [
        { key: 'Car', amount: 60, count: 1 },
        { key: 'Groceries', amount: 25, count: 2 },
      ],
      total_groups: 2,
      incomplete_months: [],
    });
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
    expect(getEffectiveSpending).toHaveBeenCalledWith('user-1', {
      startDate: RANGE.start_date,
      endDate: RANGE.end_date,
    });
  });

  it('returns zeros for a range with no data', async () => {
    expect((await summarize()).structuredContent).toEqual({
      ...RANGE,
      group_by: 'category',
      expenses: 0,
      income: 0,
      groups: [],
      total_groups: 0,
      incomplete_months: [],
    });
  });

  it.each([
    [undefined, 10],
    [50, 50],
  ])('with top_n %s returns the %s largest groups and says how many exist', async (top_n, expected) => {
    getEffectiveSpending.mockResolvedValue(spendingOf(merchants(60)));
    const { groups, total_groups } = (await summarize({ group_by: 'merchant', top_n })).structuredContent;

    expect(groups).toHaveLength(expected);
    expect(groups[0]).toEqual({ key: 'Shop 0', amount: 100, count: 1 });
    expect(total_groups).toBe(60);
  });

  it('returns every month in order, whatever top_n is', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([
      effectiveRow(1, { date: '2026-03-01' }),
      effectiveRow(2, { date: '2026-02-01', amount: 99 }),
      effectiveRow(3, { date: '2026-01-01' }),
    ]));
    const result = await summarize({ start_date: '2026-01-01', group_by: 'month', top_n: 1 });

    expect(result.structuredContent.groups.map((group: { key: string }) => group.key)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
    expect(result.structuredContent.total_groups).toBe(3);
  });

  it('cuts long merchant names and labels missing ones', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([
      effectiveRow(1, { name: 'x'.repeat(250), amount: 20 }),
      effectiveRow(2, { name: '' }),
    ]));
    const { groups } = (await summarize({ group_by: 'merchant' })).structuredContent;

    expect(groups.map((group: { key: string }) => group.key)).toEqual(['x'.repeat(200), 'Unknown']);
  });

  it.each([
    ['end_date must be on or after start_date', { start_date: '2026-12-01' }],
    ['The date range can cover at most 24 months', { start_date: '2024-11-30' }],
    ['Must be a real date written as YYYY-MM-DD', { start_date: '2026-02-30' }],
    ['Must be a real date written as YYYY-MM-DD', { end_date: 'yesterday' }],
    ['top_n', { top_n: 0 }],
    ['top_n', { top_n: 51 }],
  ])('answers with the tool error "%s" for %o', async (message, args) => {
    const result = await summarize(args);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(message);
    expect(getEffectiveSpending).not.toHaveBeenCalled();
  });

  it('returns only the data of the token user', async () => {
    getEffectiveSpending.mockImplementation(async (userId: string) =>
      spendingOf([effectiveRow(1, { merchant: `Shop of ${userId}` })])
    );

    for (const userId of ['user-1', 'user-2']) {
      const result = await summarize({ group_by: 'merchant', user_id: 'someone-else' }, userId);

      expect(getEffectiveSpending).toHaveBeenLastCalledWith(userId, expect.anything());
      expect(result.structuredContent.groups).toEqual([{ key: `Shop of ${userId}`, amount: 10, count: 1 }]);
    }
  });

  it('logs one line with the number of groups it returned', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf(merchants(5)));
    await summarize({ group_by: 'merchant', top_n: 2 });

    expect(logs.errorLines()).toEqual([]);
    expect(logs.infoLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'mcp_tool_call',
        tool: 'get_spending_summary',
        userId: 'user-1',
        clientId: 'client-1',
        rowCount: 2,
        durationMs: expect.any(Number),
        ok: true,
      },
    ]);
  });

  it('hides the cause when loading fails', async () => {
    getEffectiveSpending.mockRejectedValue(new Error('database down at db.internal'));

    expect(await summarize()).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Could not load your data. Please try again.' }],
    });
    expect(logs.infoLines()).toEqual([]);
    expect(logs.errorLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'mcp_tool_call',
        tool: 'get_spending_summary',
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
