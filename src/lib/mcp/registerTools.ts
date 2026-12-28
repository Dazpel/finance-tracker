import type { McpServer } from '@modelcontextprotocol/server';
import { registerGetBudgetStatus } from './tools/getBudgetStatus';
import { registerGetSpendingSummary } from './tools/getSpendingSummary';
import { registerListTransactions } from './tools/listTransactions';

export function registerTools(server: McpServer): void {
  registerGetBudgetStatus(server);
  registerGetSpendingSummary(server);
  registerListTransactions(server);
}
