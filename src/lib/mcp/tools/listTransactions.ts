import type { McpServer } from '@modelcontextprotocol/server';
import { CURSOR_ERROR_MESSAGE, READ_ONLY_ANNOTATIONS, TOOL_ERROR_REASONS } from '@lib/mcp/constants';
import { decodeCursor, encodeCursor } from '@lib/mcp/cursor';
import { listTransactionsInput, listTransactionsOutput, type ListTransactionsOutput } from '@lib/mcp/schemas';
import { toListedTransaction, toToolError, toToolResult } from '@lib/mcp/serialize';
import { withToolLogging } from '@lib/mcp/withToolLogging';
import { getEffectiveSpending } from '@lib/spending/getEffectiveSpending';
import type { EffectiveTransaction } from '@lib/spending/types';

const DESCRIPTION =
  'Lists the signed-in user\'s transactions between two dates, newest first, optionally only one category or those ' +
  'whose name or merchant contains a text. Dates are ISO YYYY-MM-DD and inclusive: resolve phrases like "last week" ' +
  'yourself, using today\'s date. Amounts are positive, in the account currency; kind gives the direction. For more ' +
  'rows, repeat the call with next_cursor as cursor. If incomplete_months is not empty, tell the user those months ' +
  'may be incomplete. Read-only.';

const invalidCursor = () => ({
  result: toToolError(CURSOR_ERROR_MESSAGE),
  rowCount: 0 as const,
  ok: false as const,
  reason: TOOL_ERROR_REASONS.invalidCursor,
});

const matches = (row: EffectiveTransaction, category?: string, search?: string) => {
  if (category && row.category !== category) return false;
  if (!search) return true;
  const text = search.toLowerCase();
  return row.name.toLowerCase().includes(text) || (row.merchant?.toLowerCase().includes(text) ?? false);
};

export function registerListTransactions(server: McpServer) {
  server.registerTool(
    'list_transactions',
    {
      title: 'List transactions',
      description: DESCRIPTION,
      inputSchema: listTransactionsInput,
      outputSchema: listTransactionsOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    withToolLogging('list_transactions', async ({ userId, args: { cursor, limit, ...query } }) => {
      const { start_date, end_date, category, search } = query;
      const offset = cursor === undefined ? 0 : decodeCursor(cursor, query);
      if (offset === null) return invalidCursor();

      const { transactions: rows, incompleteMonths } = await getEffectiveSpending(userId, { startDate: start_date, endDate: end_date });
      const matched = rows.filter((row) => matches(row, category, search));
      if (cursor !== undefined && offset >= matched.length) return invalidCursor();

      const nextOffset = offset + limit;
      const result: ListTransactionsOutput = {
        start_date,
        end_date,
        transactions: matched.slice(offset, nextOffset).map(toListedTransaction),
        total_matched: matched.length,
        next_cursor: nextOffset < matched.length ? encodeCursor(nextOffset, query) : null,
        incomplete_months: incompleteMonths,
      };
      return { result: toToolResult(result), rowCount: result.transactions.length };
    })
  );
}
