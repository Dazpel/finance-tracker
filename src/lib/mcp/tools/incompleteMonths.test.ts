import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyMcpToken } = vi.hoisted(() => ({ verifyMcpToken: vi.fn() }));

vi.mock('@lib/auth/requireMcpUser', () => ({ verifyMcpToken }));
vi.mock('@lib/prisma/prismaClient', async () => {
  const { createFakePrisma } = await import('@lib/reports/testing/fakePrisma');
  const fake = createFakePrisma();
  return { default: { ...fake.client, plaidAccount: { findMany: async () => [] } }, fake };
});

import { listTransactionsOutput, spendingSummaryOutput } from '@lib/mcp/schemas';
import { authInfoFor } from '@lib/mcp/testing/fixtures';
import { callTool, listTool } from '@lib/mcp/testing/mcpClient';
import { spyOnToolLogs } from '@lib/mcp/testing/toolLogs';
import * as prismaModule from '@lib/prisma/prismaClient';
import type { createFakePrisma } from '@lib/reports/testing/fakePrisma';
import { REPORT_ID, reportRow, syncedRow, USER_ID } from '@lib/reports/testing/fixtures';

const { fake } = prismaModule as unknown as { fake: ReturnType<typeof createFakePrisma> };

const RANGE = { start_date: '2025-10-01', end_date: '2025-12-31' };

const lostBankData = { report: [reportRow({ expenses: -3200, total: -3200 })] };
const partlySynced = {
  report: [reportRow({ status: 'APPROVED', autoMaintainedAt: null, createdAt: new Date('2025-12-01') })],
  transaction: [
    {
      id: 'frozen-1',
      userId: USER_ID,
      reportId: REPORT_ID,
      transaction_id: 'ftx-1',
      name: 'Rent',
      amount: 900,
      date: '2025-11-02',
      category: ['others'],
    },
  ],
  syncedTransaction: [syncedRow(1, { date: '2025-11-20', pending: false, pending_transaction_id: null })],
};

let logs: ReturnType<typeof spyOnToolLogs>;

beforeEach(() => {
  logs = spyOnToolLogs();
  verifyMcpToken.mockReset().mockImplementation(async (_req: Request, token: string) => authInfoFor(token));
});

afterEach(() => logs.restore());

// Everything but the token check and the database is real.
describe.each([
  ['get_spending_summary', spendingSummaryOutput],
  ['list_transactions', listTransactionsOutput],
])('incomplete_months of %s', (tool, outputSchema) => {
  it.each([
    ['a month whose bank data is gone but whose report has totals', lostBankData, USER_ID, ['2025-11']],
    ['a partly synced month that also has a hand-made report', partlySynced, USER_ID, ['2025-11']],
    ['a fully synced month', { syncedTransaction: partlySynced.syncedTransaction }, USER_ID, []],
    ["another user's report", lostBankData, 'user-2', []],
    ["another user's hand-made report", partlySynced, 'user-2', []],
  ])('is right for %s', async (_label, data, userId, expected) => {
    fake.reset(data);
    const { isError, structuredContent } = await callTool(tool, RANGE, userId);

    expect(isError).toBeFalsy();
    expect(structuredContent.incomplete_months).toEqual(expected);
    expect(outputSchema.parse(structuredContent)).toEqual(structuredContent);
  });

  it('is declared in the output schema, and the description says to mention it', async () => {
    const { description, outputSchema: published } = await listTool(tool);

    expect(published.required).toContain('incomplete_months');
    expect(published.properties.incomplete_months.description).toContain('get_budget_status');
    expect(description).toMatch(/incomplete_months is not empty, tell the user/);
  });
});
