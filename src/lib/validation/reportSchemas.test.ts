import { describe, expect, it } from 'vitest';
import { parseCSV } from 'utils/csvParser';
import { LOCAL_ACCOUNT_ID } from 'utils/constants';
import {
  ApproveReportBodySchema,
  CreateRecurringReportBodySchema,
  CreateReportBodySchema,
  MAX_REPORT_TRANSACTIONS,
  UpdateReportBodySchema,
} from './reportSchemas';

const REPORT_ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';

// What the server receives: undefined keys are dropped by JSON.
const overTheWire = (value: unknown) => JSON.parse(JSON.stringify(value));

const plaidRow = {
  transaction_id: 'tx-1',
  account_id: 'acc-1',
  name: 'COFFEE SHOP',
  original_description: null,
  merchant_name: null,
  amount: 4.5,
  date: '2026-12-05',
  category: ['Food & Drink'],
  pending: false,
  location: { city: null },
  personal_finance_category: null,
};
const manualRow = {
  transaction_id: '0b0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10',
  account_id: LOCAL_ACCOUNT_ID,
  date: '2026-12-05',
  original_description: 'New Transaction',
  category: ['Others'],
  amount: 0,
  notes: undefined,
};
const editedRow = { ...plaidRow, amount: -Number(''), notes: 'Split with Ana\n50/50', category: ['food & drink'] };

const createBody = (transactions: unknown) => overTheWire({ reportName: 'December 2026', transactions });
const isValid = (transactions: unknown) => CreateReportBodySchema.safeParse(createBody(transactions)).success;

describe('CreateReportBodySchema', () => {
  it.each([
    ['a Plaid row', plaidRow],
    ['a manual row without a name', manualRow],
    ['a row edited in the modal', editedRow],
    ['a refund', { ...plaidRow, amount: -20.01 }],
    ['a row without a category', { ...plaidRow, category: null }],
    ['null notes', { ...plaidRow, notes: null }],
    ['an empty name', { ...plaidRow, name: '' }],
    ['a cleared date input', { ...manualRow, date: '' }],
  ])('accepts %s', (_label, row) => {
    expect(isValid([row])).toBe(true);
  });

  it.each(['original_description', 'name'] as const)('accepts rows imported from a CSV file (%s)', (field) => {
    const csv = 'Date,Description,Category,Amount\n12/05/2026,"Rent, December",Bills & Utilities,-1500\n5 Dec 26,Gift,x,abc';
    const rows = parseCSV(csv, field);

    expect(rows).toHaveLength(2);
    expect(isValid(rows)).toBe(true);
  });

  it('accepts a very large month and rejects an unbounded list', () => {
    expect(isValid(Array(5_000).fill(plaidRow))).toBe(true);
    expect(isValid(Array(MAX_REPORT_TRANSACTIONS + 1).fill(plaidRow))).toBe(false);
  });

  it('drops fields the client must not control', () => {
    const parsed = CreateReportBodySchema.parse(
      createBody([{ ...plaidRow, id: 'x', userId: 'user-2', reportId: 'report-2' }])
    );

    expect(Object.keys(parsed.transactions[0]).sort()).toEqual(
      ['account_id', 'amount', 'category', 'date', 'name', 'original_description', 'transaction_id']
    );
  });

  it.each([
    ['a text amount', { ...plaidRow, amount: '4.5' }],
    ['a NaN amount (null in JSON)', { ...plaidRow, amount: NaN }],
    ['a missing amount', { ...plaidRow, amount: undefined }],
    ['a non-text date', { ...plaidRow, date: { gte: '2026' } }],
    ['a non-text name', { ...plaidRow, name: { set: 'x' } }],
    ['a category that is not a list', { ...plaidRow, category: 'Car' }],
    ['a missing transaction id', { ...plaidRow, transaction_id: undefined }],
    ['a NUL character', { ...plaidRow, name: 'a\0b' }],
    ['a null row', null],
  ])('rejects %s', (_label, row) => {
    expect(isValid([row])).toBe(false);
  });

  it('rejects an infinite amount', () => {
    const body = JSON.parse(`{"reportName":"x","transactions":[${JSON.stringify(plaidRow).replace('4.5', '1e999')}]}`);
    expect(CreateReportBodySchema.safeParse(body).success).toBe(false);
  });

  it.each([undefined, null, '', 5, {}])('rejects the report name %j', (reportName) => {
    expect(CreateReportBodySchema.safeParse({ reportName, transactions: [] }).success).toBe(false);
  });
});

describe('UpdateReportBodySchema', () => {
  const body = { reportId: REPORT_ID, reportName: 'December 2026', transactions: [editedRow] };

  const loaded = {
    status: 'DRAFT',
    updatedAt: new Date(0).toISOString(),
    rows: [{ transaction_id: 'tx-1', category: ['Shopping'], amount: 4.5, notes: undefined }],
  };

  it('accepts the edit page payload, with or without what the page loaded', () => {
    expect(UpdateReportBodySchema.safeParse(overTheWire({ ...body, loaded })).success).toBe(true);
    expect(UpdateReportBodySchema.safeParse(overTheWire(body)).success).toBe(true);
  });

  it.each([
    null,
    {},
    { ...loaded, status: 'OPEN' },
    { ...loaded, updatedAt: 'yesterday' },
    { ...loaded, rows: [{ transaction_id: 5 }] },
    { ...loaded, rows: 'tx-1' },
  ])('rejects a malformed baseline (%j)', (malformed) => {
    expect(UpdateReportBodySchema.safeParse(overTheWire({ ...body, loaded: malformed })).success).toBe(false);
  });

  it('rejects a malformed report id', () => {
    expect(UpdateReportBodySchema.safeParse({ ...body, reportId: 'nope' }).success).toBe(false);
  });
});

describe('ApproveReportBodySchema', () => {
  it.each([{}, { displayedTotals: { revenue: 1, expenses: -2.5, total: -1.5 } }])('accepts %j', (body) => {
    expect(ApproveReportBodySchema.safeParse(body).success).toBe(true);
  });

  it.each([null, { displayedTotals: { total: '5' } }, { displayedTotals: { totl: 5 } }, { displayedTotals: [5] }])(
    'rejects %j',
    (body) => {
      expect(ApproveReportBodySchema.safeParse(body).success).toBe(false);
    }
  );
});

describe('CreateRecurringReportBodySchema', () => {
  const row = {
    account_id: 'acc-1',
    stream_id: 'stream-1',
    description: 'Rent',
    amount: 1500,
    last_date: '2024-01-31',
    frequency: 'MONTHLY',
  };
  const body = (outflowTransactions: unknown) => ({
    transactions: { inflows: [], outflows: [] },
    reportName: 'Recurring 2026-12',
    reportData: { inflow: 0, outflow: 1500, total: '1500.00', inflowTransactions: [], outflowTransactions },
  });

  it('accepts the create page payload, including an edited row with no charge day', () => {
    const rows = [row, { ...row, description: '', amount: 0, last_date: '2024-01-' }];
    expect(CreateRecurringReportBodySchema.safeParse(body(rows)).success).toBe(true);
  });

  it.each([[[{ ...row, amount: '1' }]], [[{ ...row, stream_id: 1 }]], ['rows'], [undefined]])(
    'rejects invalid rows (%j)',
    (rows) => {
      expect(CreateRecurringReportBodySchema.safeParse(body(rows)).success).toBe(false);
    }
  );
});
