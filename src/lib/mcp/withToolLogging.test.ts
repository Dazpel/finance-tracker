import type { ServerContext } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { LOAD_ERROR_MESSAGE, TOOL_ERROR_REASONS } from './constants';
import { toToolError, toToolResult } from './serialize';
import { authInfoFor } from './testing/fixtures';
import { spyOnToolLogs } from './testing/toolLogs';
import { withToolLogging } from './withToolLogging';

const contextWith = (http?: object) => ({ http }) as unknown as ServerContext;
const signedIn = contextWith({ authInfo: authInfoFor('user-1') });
const ARGS = { search: 'Corner Shop' };
const RESULT = toToolResult({ name: 'Corner Shop', amount: 12.5 });

const failWith = (error: unknown) =>
  withToolLogging('some_tool', async () => {
    throw error;
  });

let logs: ReturnType<typeof spyOnToolLogs>;

beforeEach(() => {
  logs = spyOnToolLogs();
});

afterEach(() => logs.restore());

/** The only line of the call, which must have gone to the given stream. */
const onlyLine = (stream: 'info' | 'error') => {
  const [info, error] = [logs.infoLines(), logs.errorLines()];
  expect([info.length, error.length]).toEqual(stream === 'info' ? [1, 0] : [0, 1]);
  return JSON.parse([...info, ...error][0]);
};

describe('withToolLogging', () => {
  it('runs the tool as the token user and returns its result', async () => {
    const run = vi.fn(async () => ({ result: RESULT, rowCount: 3 }));

    expect(await withToolLogging('some_tool', run)(ARGS, signedIn)).toBe(RESULT);
    expect(run.mock.calls).toEqual([[{ userId: 'user-1', args: ARGS, ctx: signedIn }]]);
  });

  it('logs a successful call without its arguments or result', async () => {
    await withToolLogging('some_tool', async () => ({ result: RESULT, rowCount: 3 }))(ARGS, signedIn);
    const line = onlyLine('info');

    expect(line).toEqual({
      event: 'mcp_tool_call',
      tool: 'some_tool',
      userId: 'user-1',
      clientId: 'client-1',
      rowCount: 3,
      durationMs: expect.any(Number),
      ok: true,
    });
    expect(Number.isInteger(line.durationMs) && line.durationMs >= 0).toBe(true);
  });

  it('logs the reason when the tool refuses its input', async () => {
    const refusal = toToolError('Bad cursor');
    const handler = withToolLogging('some_tool', async () => ({
      result: refusal,
      rowCount: 0,
      ok: false,
      reason: TOOL_ERROR_REASONS.invalidCursor,
    }));

    expect(await handler(ARGS, signedIn)).toBe(refusal);
    expect(onlyLine('info')).toEqual({
      event: 'mcp_tool_call',
      tool: 'some_tool',
      userId: 'user-1',
      clientId: 'client-1',
      rowCount: 0,
      durationMs: expect.any(Number),
      ok: false,
      reason: 'invalid_cursor',
    });
  });

  it('hides the cause of a failure from the client and keeps its message out of the log', async () => {
    class QueryError extends Error {
      code = 'P2024';
    }
    const result = await failWith(new QueryError('Timed out reading Corner Shop 48.15'))(ARGS, signedIn);

    expect(result).toEqual(toToolError(LOAD_ERROR_MESSAGE));
    expect(onlyLine('error')).toEqual({
      event: 'mcp_tool_call',
      tool: 'some_tool',
      userId: 'user-1',
      clientId: 'client-1',
      rowCount: 0,
      durationMs: expect.any(Number),
      ok: false,
      reason: 'error',
      errorName: 'QueryError',
      errorCode: 'P2024',
    });
    expect(logs.errorLines()[0]).not.toMatch(/Corner Shop|48\.15|Timed out/);
  });

  it.each([
    ['a number', 500],
    ['a long string', 'P'.repeat(33)],
    ['free text', 'Corner Shop 48.15'],
  ])('leaves out an error code that is %s', async (_, code) => {
    await failWith(Object.assign(new Error('failed'), { code }))(ARGS, signedIn);

    expect(onlyLine('error')).not.toHaveProperty('errorCode');
  });

  it('logs only the type of a thrown value that is not an error', async () => {
    expect(await failWith('Corner Shop 48.15')(ARGS, signedIn)).toEqual(toToolError(LOAD_ERROR_MESSAGE));
    expect(onlyLine('error').errorName).toBe('string');
    expect(logs.errorLines()[0]).not.toContain('Corner Shop');
  });

  it('does not run the tool without a signed-in user', async () => {
    const run = vi.fn(async () => ({ result: RESULT, rowCount: 3 }));

    expect(await withToolLogging('some_tool', run)(ARGS, contextWith())).toEqual(toToolError(LOAD_ERROR_MESSAGE));
    expect(run).not.toHaveBeenCalled();
    expect(onlyLine('error')).toEqual({
      event: 'mcp_tool_call',
      tool: 'some_tool',
      rowCount: 0,
      durationMs: expect.any(Number),
      ok: false,
      reason: 'error',
      errorName: 'Error',
    });
  });
});
