import type { ServerContext } from '@modelcontextprotocol/server';
import { LOAD_ERROR_MESSAGE, TOOL_ERROR_REASONS } from './constants';
import { describeError } from './describeError';
import { getMcpUserId } from './getMcpUserId';
import { toToolError } from './serialize';
import type { ToolCall, ToolError, ToolOutcome } from './types';

/**
 * Turns a tool into a handler that finds the signed-in user, writes one log line per call and hides failures.
 * The line never holds the input or the result of the call.
 */
export function withToolLogging<Args, Outcome extends ToolOutcome>(
  tool: string,
  run: (call: ToolCall<Args>) => Promise<Outcome>
) {
  return async (args: Args, ctx: ServerContext): Promise<Outcome['result'] | ToolError> => {
    const startedAt = performance.now();
    const clientId = ctx.http?.authInfo?.clientId;
    let userId: string | undefined;

    // JSON.stringify leaves out the fields that are undefined.
    const toLine = (outcome: object) => {
      const durationMs = Math.round(performance.now() - startedAt);
      return JSON.stringify({ event: 'mcp_tool_call', tool, userId, clientId, durationMs, ...outcome });
    };

    try {
      userId = getMcpUserId(ctx);
      const outcome = await run({ userId, args, ctx });
      const status = outcome.ok === false ? { ok: false, reason: outcome.reason } : { ok: true };
      console.info(toLine({ rowCount: outcome.rowCount, ...status }));
      return outcome.result;
    } catch (error) {
      // The SDK would send the message of a thrown error, which can hold query details, to the assistant.
      console.error(toLine({ rowCount: 0, ok: false, reason: TOOL_ERROR_REASONS.error, ...describeError(error) }));
      return toToolError(LOAD_ERROR_MESSAGE);
    }
  };
}
