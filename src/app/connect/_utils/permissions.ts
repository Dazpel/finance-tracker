export type PermissionIcon = 'transactions' | 'reports' | 'budgets';

export interface Permission {
  icon: PermissionIcon;
  title: string;
  description: string;
}

// What the three MCP tools can read. Keep in step with src/lib/mcp/tools.
export const PERMISSIONS: Permission[] = [
  { icon: 'transactions', title: 'Transactions', description: 'Purchases, income and their categories' },
  { icon: 'reports', title: 'Reports', description: 'Spending totals by month and category' },
  { icon: 'budgets', title: 'Budgets', description: 'Your category limits and how much is used' },
];
