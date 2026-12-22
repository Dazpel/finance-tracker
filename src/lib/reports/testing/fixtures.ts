import { emptyTotals } from '../draftReport';

// Rows for fakePrisma. November 2025 is always in the past and past its grace window.
export const USER_ID = 'user-1';
export const REPORT_ID = 'report-1';

export const reportRow = (overrides: Record<string, unknown> = {}) => ({
  id: REPORT_ID,
  userId: USER_ID,
  reportName: 'November 2025',
  reportType: 'MONTHLY',
  status: 'PENDING_APPROVAL',
  month: 11,
  year: 2025,
  autoMaintainedAt: new Date('2025-12-01T00:00:00.000Z'),
  approvedAt: null,
  updatedAt: new Date('2025-12-08T10:20:30.120Z'),
  ...emptyTotals(),
  ...overrides,
});

export const syncedRow = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `row-${n}`,
  userId: USER_ID,
  transaction_id: `tx-${n}`,
  account_id: 'acc-1',
  name: `Store ${n}`,
  merchant_name: null,
  amount: 10,
  date: '2025-11-05',
  category: ['Shops'],
  userCategoryOverride: 'Shopping',
  categorySource: 'ai',
  userAmountOverride: null,
  userSoftDeleted: false,
  notes: null,
  ...overrides,
});
