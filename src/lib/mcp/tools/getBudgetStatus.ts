import type { McpServer } from '@modelcontextprotocol/server';
import { ReportType } from '@generated/prisma/browser';
import { READ_ONLY_ANNOTATIONS } from '@lib/mcp/constants';
import { budgetStatusInput, budgetStatusOutput, type BudgetStatusOutput } from '@lib/mcp/schemas';
import { toBudgetCategory, toToolResult } from '@lib/mcp/serialize';
import { withToolLogging } from '@lib/mcp/withToolLogging';
import { EXPENSE_KEYS, type ExpenseKey } from '@lib/notifications/expenseKeys';
import { toMonthKey } from '@lib/notifications/monthKey';
import prisma from '@lib/prisma/prismaClient';

const DESCRIPTION =
  'Compares the signed-in user\'s spending in one month with their limit for each expense category. Always pass ' +
  'month (YYYY-MM), resolving phrases like "last month" yourself: the default is the current month in UTC. Figures ' +
  'are the app\'s stored totals as of the last sync, net of refunds, and can briefly count a just-posted charge ' +
  'twice. When report_status is null there is no budget data; it does NOT mean nothing was spent, so use ' +
  'get_spending_summary. Read-only.';

const CATEGORY_COLUMNS = Object.fromEntries(EXPENSE_KEYS.map((key) => [key, true])) as Record<ExpenseKey, true>;

const loadBudget = (userId: string, monthKey: string) => {
  const [year, month] = monthKey.split('-').map(Number);
  return Promise.all([
    prisma.report.findFirst({
      where: { userId, month, year, reportType: ReportType.MONTHLY, autoMaintainedAt: { not: null } },
      select: { ...CATEGORY_COLUMNS, status: true },
    }),
    // Not getExpenseThresholds: it creates the row when it is missing, and this tool must not write.
    prisma.expenseThreshold.findUnique({ where: { userId }, select: CATEGORY_COLUMNS }),
  ]);
};

export function registerGetBudgetStatus(server: McpServer) {
  server.registerTool(
    'get_budget_status',
    {
      title: 'Budget status',
      description: DESCRIPTION,
      inputSchema: budgetStatusInput,
      outputSchema: budgetStatusOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    withToolLogging('get_budget_status', async ({ userId, args: { month = toMonthKey(new Date()) } }) => {
      const [report, thresholds] = await loadBudget(userId, month);

      const result: BudgetStatusOutput = {
        month,
        report_status: report?.status ?? null,
        categories: EXPENSE_KEYS.map((key) => toBudgetCategory(key, report?.[key] ?? null, thresholds?.[key] ?? 0)),
      };
      return { result: toToolResult(result), rowCount: result.categories.length };
    })
  );
}
