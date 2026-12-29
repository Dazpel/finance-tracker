import type { McpServer } from '@modelcontextprotocol/server';
import { READ_ONLY_ANNOTATIONS } from '@lib/mcp/constants';
import { spendingSummaryInput, spendingSummaryOutput, type SpendingSummaryOutput } from '@lib/mcp/schemas';
import { toSummaryGroup, toToolResult } from '@lib/mcp/serialize';
import { withToolLogging } from '@lib/mcp/withToolLogging';
import { getEffectiveSpending } from '@lib/spending/getEffectiveSpending';
import { summarizeSpending } from '@lib/spending/summarize';

const DESCRIPTION =
  'Totals the signed-in user\'s spending and income between two dates and groups the spending by category, ' +
  'merchant or month. Dates are ISO YYYY-MM-DD and inclusive: resolve phrases like "last week" yourself, using ' +
  'today\'s date. Amounts are in the account currency, and spending is net of refunds. Groups are the largest ' +
  'first; months are in date order. If incomplete_months is not empty, tell the user those months may be ' +
  'incomplete. Read-only.';

export function registerGetSpendingSummary(server: McpServer) {
  server.registerTool(
    'get_spending_summary',
    {
      title: 'Spending summary',
      description: DESCRIPTION,
      inputSchema: spendingSummaryInput,
      outputSchema: spendingSummaryOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    withToolLogging('get_spending_summary', async ({ userId, args }) => {
      const { start_date, end_date, group_by, top_n } = args;
      const { transactions: rows, incompleteMonths } = await getEffectiveSpending(userId, { startDate: start_date, endDate: end_date });
      // There are never more groups than rows, so this returns all of them.
      const { expenses, income, groups } = summarizeSpending(rows, { groupBy: group_by, topN: rows.length });
      // Months are in date order, so cutting them would drop the latest ones, not the smallest.
      const shown = group_by === 'month' ? groups : groups.slice(0, top_n);

      const result: SpendingSummaryOutput = {
        start_date,
        end_date,
        group_by,
        expenses,
        income,
        groups: shown.map(toSummaryGroup),
        total_groups: groups.length,
        incomplete_months: incompleteMonths,
      };
      return { result: toToolResult(result), rowCount: result.groups.length };
    })
  );
}
