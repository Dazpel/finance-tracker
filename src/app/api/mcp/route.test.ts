import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyMcpToken, getEffectiveSpending } = vi.hoisted(() => ({
  verifyMcpToken: vi.fn(),
  getEffectiveSpending: vi.fn(),
}));

vi.mock('@lib/auth/requireMcpUser', () => ({ verifyMcpToken }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));
vi.mock('@lib/spending/getEffectiveSpending', () => ({ getEffectiveSpending }));

import { authInfoFor, effectiveRow, spendingOf } from '@lib/mcp/testing/fixtures';
import { callTool, MCP_URL, post, readResult } from '@lib/mcp/testing/mcpClient';
import { spyOnToolLogs } from '@lib/mcp/testing/toolLogs';
import { GET, POST } from './route';

const USERS = ['user-1', 'user-2'];
const RANGE = { start_date: '2026-11-01', end_date: '2026-11-30' };

const initialize = () =>
  post('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  });

let logs: ReturnType<typeof spyOnToolLogs>;

beforeEach(() => {
  logs = spyOnToolLogs();
  // The bearer token stands in for the user it belongs to.
  verifyMcpToken.mockReset().mockImplementation(async (_req: Request, token?: string) =>
    token && USERS.includes(token) ? authInfoFor(token) : undefined
  );
  getEffectiveSpending
    .mockReset()
    .mockImplementation(async (userId: string) =>
      spendingOf([effectiveRow(1, { name: `Purchase of ${userId}` })])
    );
});

afterEach(() => logs.restore());

describe('/api/mcp sign-in', () => {
  it.each([
    ['GET', GET],
    ['POST', POST],
  ])('answers %s without a token with a challenge that names the metadata document', async (method, handler) => {
    const response = await handler(new Request(MCP_URL, { method }));

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://app.example.com/.well-known/oauth-protected-resource"'
    );
  });

  it('answers a rejected token with 401', async () => {
    expect((await post('tools/list', {}, 'unknown')).status).toBe(401);
  });

  it('answers a token without the read scope with 403', async () => {
    verifyMcpToken.mockResolvedValue({
      token: 'user-1',
      clientId: 'client-1',
      scopes: [],
      extra: { userId: 'user-1' },
    });

    const response = await post('tools/list');

    expect(response.status).toBe(403);
    expect(response.headers.get('www-authenticate')).toContain('mcp:read');
  });

  it('answers 500 without a sign-in challenge when verification itself fails', async () => {
    const failure = Object.assign(new TypeError('database down at db.internal'), { code: 'P1001' });
    verifyMcpToken.mockRejectedValue(failure);

    const response = await post('tools/list');

    expect(response.status).toBe(500);
    expect(response.headers.get('www-authenticate')).toBeNull();
    const body = await response.text();
    expect(JSON.parse(body).error).toBe('server_error');
    expect(body).not.toContain('database');
    expect(logs.errorLines().map((line) => JSON.parse(line))).toEqual([
      { event: 'mcp_auth_error', errorName: 'TypeError', errorCode: 'P1001' },
    ]);
    expect(logs.errorLines()[0]).not.toMatch(/database|db\.internal|user-1/);
  });
});

describe('/api/mcp server', () => {
  it('declares that its tool list does not change', async () => {
    expect((await readResult(await initialize())).capabilities.tools).toEqual({ listChanged: false });
  });

  it('does not hold a GET stream open', async () => {
    const response = await GET(
      new Request(MCP_URL, { headers: { authorization: 'Bearer user-1', accept: 'text/event-stream' } })
    );

    expect(response.status).toBe(405);
  });
});

describe('/api/mcp tools', () => {
  it('lists exactly the three read-only tools', async () => {
    const { tools } = await readResult(await post('tools/list'));

    expect(tools.map(({ name }: { name: string }) => name).sort()).toEqual([
      'get_budget_status',
      'get_spending_summary',
      'list_transactions',
    ]);
    for (const { annotations } of tools) {
      expect(annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
  });

  it.each(USERS)('returns only the data of the token user %s', async (userId) => {
    const result = await callTool('list_transactions', { ...RANGE, userId: 'someone-else' }, userId);

    expect(result.structuredContent.transactions).toMatchObject([{ name: `Purchase of ${userId}` }]);
  });

  it('hides the cause when the lookup fails', async () => {
    getEffectiveSpending.mockRejectedValue(new Error('database down at db.internal'));
    const result = await callTool('list_transactions', RANGE);

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain('database');
  });
});
