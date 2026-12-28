import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyMcpToken, getEffectiveSpending } = vi.hoisted(() => ({
  verifyMcpToken: vi.fn(),
  getEffectiveSpending: vi.fn(),
}));

vi.mock('@lib/auth/requireMcpUser', () => ({ verifyMcpToken }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));
vi.mock('@lib/spending/getEffectiveSpending', () => ({ getEffectiveSpending }));

import { CANONICAL_CATEGORIES } from '@lib/categories';
import { authInfoFor, effectiveRow, spendingOf } from '@lib/mcp/testing/fixtures';
import { callTool, listTool } from '@lib/mcp/testing/mcpClient';
import { spyOnToolLogs } from '@lib/mcp/testing/toolLogs';

const RANGE = { start_date: '2026-11-01', end_date: '2026-11-30' };
const CURSOR_ERROR = 'Invalid or expired cursor. Start again without a cursor.';

const list = (args: object = {}, token?: string) => callTool('list_transactions', { ...RANGE, ...args }, token);
const rows = (count: number) => Array.from({ length: count }, (_, i) => effectiveRow(i));
const namesIn = (result: { structuredContent: { transactions: { name: string }[] } }) =>
  result.structuredContent.transactions.map(({ name }) => name);

let logs: ReturnType<typeof spyOnToolLogs>;

beforeEach(() => {
  logs = spyOnToolLogs();
  verifyMcpToken.mockReset().mockImplementation(async (_req: Request, token: string) => authInfoFor(token));
  getEffectiveSpending.mockReset().mockResolvedValue(spendingOf());
});

afterEach(() => logs.restore());

describe('list_transactions', () => {
  it('is listed as a read-only tool that cannot be asked about another user', async () => {
    const tool = await listTool('list_transactions');

    expect(tool).toMatchObject({
      title: expect.any(String),
      annotations: { readOnlyHint: true, openWorldHint: false },
      outputSchema: { type: 'object' },
    });
    expect(tool.description.length).toBeLessThanOrEqual(500);
    expect(Object.keys(tool.inputSchema.properties).sort()).toEqual([
      'category',
      'cursor',
      'end_date',
      'limit',
      'search',
      'start_date',
    ]);
    expect(tool.inputSchema.required.sort()).toEqual(['end_date', 'start_date']);
  });

  it('returns the rows and echoes the range', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([
      effectiveRow(1, { merchant: 'Corner Shop', institution: 'Test Bank', pending: true, amount: -12.5 }),
    ]));
    const result = await list();

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      ...RANGE,
      transactions: [
        {
          date: '2026-11-10',
          name: 'Purchase 1',
          merchant: 'Corner Shop',
          amount: 12.5,
          kind: 'refund',
          category: 'Groceries',
          institution: 'Test Bank',
          pending: true,
        },
      ],
      total_matched: 1,
      next_cursor: null,
      incomplete_months: [],
    });
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
    expect(getEffectiveSpending).toHaveBeenCalledWith('user-1', {
      startDate: RANGE.start_date,
      endDate: RANGE.end_date,
    });
  });

  it('returns an empty list for a range with no data', async () => {
    expect((await list()).structuredContent).toEqual({
      ...RANGE,
      transactions: [],
      total_matched: 0,
      next_cursor: null,
      incomplete_months: [],
    });
  });

  it('filters by category', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([effectiveRow(1), effectiveRow(2, { category: 'Car' })]));

    expect(namesIn(await list({ category: 'car' }))).toEqual(['Purchase 2']);
  });

  it('searches names and merchants for plain text in any case', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([
      effectiveRow(1, { name: 'SQ *COFFEE.CO' }),
      effectiveRow(2, { merchant: 'Coffee.Co' }),
      effectiveRow(3, { name: 'coffee-co' }),
    ]));
    const result = await list({ search: ' coffee.co ' });

    expect(namesIn(result)).toEqual(['SQ *COFFEE.CO', 'Purchase 2']);
    expect(result.structuredContent.total_matched).toBe(2);
  });

  it('cuts a long name', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([effectiveRow(1, { name: 'x'.repeat(250) })]));

    expect(namesIn(await list())).toEqual(['x'.repeat(200)]);
  });

  it.each([
    [undefined, 50],
    [200, 200],
  ])('with limit %s returns %s rows', async (limit, expected) => {
    getEffectiveSpending.mockResolvedValue(spendingOf(rows(250)));
    const result = await list({ limit });

    expect(result.structuredContent.transactions).toHaveLength(expected);
    expect(result.structuredContent.total_matched).toBe(250);
  });

  it('pages through every row once', async () => {
    const all = rows(120);
    getEffectiveSpending.mockResolvedValue(spendingOf(all));
    const first = await list({ limit: 50 });
    const second = await list({ limit: 50, cursor: first.structuredContent.next_cursor });
    const third = await list({ limit: 50, cursor: second.structuredContent.next_cursor });
    const pages = [first, second, third].map(namesIn);

    expect(pages.map((page) => page.length)).toEqual([50, 50, 20]);
    expect(pages.flat()).toEqual(all.map(({ name }) => name));
    expect(third.structuredContent.next_cursor).toBeNull();
  });

  it('gives no cursor when the last page is full', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf(rows(50)));

    expect((await list()).structuredContent.next_cursor).toBeNull();
  });

  describe('cursor errors', () => {
    const cursorError = { isError: true, content: [{ type: 'text', text: CURSOR_ERROR }] };

    // The last call is the refused one.
    afterEach(() => {
      expect(logs.errorLines()).toEqual([]);
      expect(JSON.parse(logs.infoLines().at(-1) ?? '')).toMatchObject({
        rowCount: 0,
        ok: false,
        reason: 'invalid_cursor',
      });
    });

    it('refuses a random string', async () => {
      expect(await list({ cursor: 'not-a-cursor' })).toEqual(cursorError);
    });

    it('refuses a cursor of more than 512 characters', async () => {
      expect(await list({ cursor: 'A'.repeat(513) })).toEqual(cursorError);
    });

    it('refuses a cursor from a different query', async () => {
      getEffectiveSpending.mockResolvedValue(spendingOf(rows(120)));
      const { next_cursor } = (await list()).structuredContent;

      expect(await list({ cursor: next_cursor, search: 'purchase' })).toEqual(cursorError);
    });

    it('refuses an offset beyond the end of the list', async () => {
      getEffectiveSpending.mockResolvedValue(spendingOf(rows(120)));
      const { next_cursor } = (await list()).structuredContent;
      getEffectiveSpending.mockResolvedValue(spendingOf(rows(50)));

      expect(await list({ cursor: next_cursor })).toEqual(cursorError);
    });
  });

  it.each([
    ['end_date must be on or after start_date', { start_date: '2026-12-01' }],
    ['The date range can cover at most 24 months', { start_date: '2024-11-30' }],
    ['Must be a real date written as YYYY-MM-DD', { start_date: '2026-02-30' }],
    ['Must be a real date written as YYYY-MM-DD', { end_date: 'yesterday' }],
    ['limit', { limit: 201 }],
    ['search', { search: ' ' }],
    [CANONICAL_CATEGORIES.join(', '), { category: 'Travel' }],
  ])('answers with the tool error "%s" for %o', async (message, args) => {
    const result = await list(args);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(message);
    expect(getEffectiveSpending).not.toHaveBeenCalled();
  });

  it('returns only the data of the token user, also with another user\'s cursor', async () => {
    getEffectiveSpending.mockImplementation(async (userId: string) =>
      spendingOf(rows(60).map((row) => ({ ...row, name: `${userId} ${row.name}` })))
    );
    let cursor: string | undefined;

    for (const userId of ['user-1', 'user-2']) {
      const result = await list({ user_id: 'someone-else', cursor }, userId);

      expect(getEffectiveSpending).toHaveBeenLastCalledWith(userId, expect.anything());
      expect(namesIn(result).length).toBeGreaterThan(0);
      expect(namesIn(result).every((name) => name.startsWith(`${userId} `))).toBe(true);
      cursor = result.structuredContent.next_cursor;
    }
  });

  it('logs one line that holds nothing about the query or the rows', async () => {
    getEffectiveSpending.mockResolvedValue(spendingOf([
      effectiveRow(1, { name: 'SQ *CORNER', merchant: 'Corner Shop', institution: 'Test Bank', amount: 48.15 }),
      effectiveRow(2, { name: 'Corner Cafe', amount: 7.35 }),
    ]));
    expect((await list({ search: 'corner', category: 'Groceries' })).structuredContent.total_matched).toBe(2);

    expect(logs.errorLines()).toEqual([]);
    expect(logs.infoLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'mcp_tool_call',
        tool: 'list_transactions',
        userId: 'user-1',
        clientId: 'client-1',
        rowCount: 2,
        durationMs: expect.any(Number),
        ok: true,
      },
    ]);
    expect(logs.infoLines()[0]).not.toMatch(/corner|cafe|test bank|groceries|48\.15|7\.35|2026-11/i);
  });

  it('hides the cause when loading fails', async () => {
    getEffectiveSpending.mockRejectedValue(new Error('database down at db.internal'));

    expect(await list()).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'Could not load your data. Please try again.' }],
    });
    expect(logs.infoLines()).toEqual([]);
    expect(logs.errorLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'mcp_tool_call',
        tool: 'list_transactions',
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
