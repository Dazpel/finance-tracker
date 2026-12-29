import type { ServerContext } from '@modelcontextprotocol/server';

/** The app user a tool call runs as. It comes only from the verified token, never from tool input. */
export function getMcpUserId(ctx: Pick<ServerContext, 'http'>): string {
  const userId = ctx.http?.authInfo?.extra?.userId;
  if (typeof userId !== 'string' || !userId) throw new Error('MCP request has no authenticated user');
  return userId;
}
