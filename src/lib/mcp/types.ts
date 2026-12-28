import type { ServerContext } from '@modelcontextprotocol/server';
import type { TOOL_ERROR_REASONS } from './constants';
import type { toToolError } from './serialize';

export type ToolErrorReason = (typeof TOOL_ERROR_REASONS)[keyof typeof TOOL_ERROR_REASONS];
export type ToolError = ReturnType<typeof toToolError>;

export interface ToolCall<Args> {
  userId: string;
  args: Args;
  ctx: ServerContext;
}

/** What a tool returns: its result, or an error for input that passed the schema but cannot be used. */
export type ToolOutcome =
  | { result: object; rowCount: number; ok?: true }
  | { result: ToolError; rowCount: 0; ok: false; reason: ToolErrorReason };
