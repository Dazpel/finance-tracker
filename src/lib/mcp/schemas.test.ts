import { describe, expect, it } from 'vitest';
import { CANONICAL_CATEGORIES } from '@lib/categories';
import { listTransactionsInput, spendingSummaryInput } from './schemas';

const RANGE = { start_date: '2026-11-01', end_date: '2026-11-30' };

type InputSchema = typeof listTransactionsInput | typeof spendingSummaryInput;

const messagesOf = (schema: InputSchema, input: object) =>
  schema.safeParse(input).error?.issues.map((issue) => issue.message) ?? [];

describe.each([
  ['listTransactionsInput', listTransactionsInput],
  ['spendingSummaryInput', spendingSummaryInput],
])('%s date range', (_, schema) => {
  it.each([
    ['a single day', '2026-11-10', '2026-11-10'],
    ['a leap day', '2028-02-29', '2028-03-01'],
    ['the longest range', '2025-01-01', '2026-12-31'],
    ['the longest range from a leap day', '2024-02-29', '2026-02-28'],
  ])('accepts %s', (_name, start_date, end_date) => {
    expect(messagesOf(schema, { start_date, end_date })).toEqual([]);
  });

  it.each([
    ['30 February', '2026-02-30'],
    ['29 February outside a leap year', '2026-02-29'],
    ['another date order', '11/01/2026'],
    ['a date with a time', '2026-11-01T00:00:00Z'],
    ['words', 'last week'],
    ['nothing', undefined],
  ])('rejects %s with one message', (_name, start_date) => {
    expect(messagesOf(schema, { ...RANGE, start_date })).toEqual(['Must be a real date written as YYYY-MM-DD']);
  });

  it('rejects an end before the start', () => {
    expect(messagesOf(schema, { start_date: '2026-11-02', end_date: '2026-11-01' })).toEqual([
      'end_date must be on or after start_date',
    ]);
  });

  it.each([
    ['2025-01-01', '2027-01-01'],
    ['2024-02-29', '2026-03-01'],
  ])('rejects %s to %s as over 24 months', (start_date, end_date) => {
    expect(messagesOf(schema, { start_date, end_date })).toEqual(['The date range can cover at most 24 months']);
  });
});

describe('spendingSummaryInput', () => {
  it('groups by category and returns ten groups by default', () => {
    expect(spendingSummaryInput.parse(RANGE)).toEqual({ ...RANGE, group_by: 'category', top_n: 10 });
  });

  it.each([1, 50])('accepts top_n %s', (top_n) => {
    expect(messagesOf(spendingSummaryInput, { ...RANGE, top_n })).toEqual([]);
  });

  it.each([0, 51, 1.5, '10'])('rejects top_n %s', (top_n) => {
    expect(messagesOf(spendingSummaryInput, { ...RANGE, top_n })).toHaveLength(1);
  });

  it('rejects an unknown grouping', () => {
    expect(messagesOf(spendingSummaryInput, { ...RANGE, group_by: 'account' })).toHaveLength(1);
  });
});

describe('listTransactionsInput', () => {
  it('returns fifty rows by default', () => {
    expect(listTransactionsInput.parse(RANGE)).toEqual({ ...RANGE, limit: 50 });
  });

  it.each([1, 200])('accepts limit %s', (limit) => {
    expect(messagesOf(listTransactionsInput, { ...RANGE, limit })).toEqual([]);
  });

  it.each([0, 201, 1.5])('rejects limit %s', (limit) => {
    expect(messagesOf(listTransactionsInput, { ...RANGE, limit })).toHaveLength(1);
  });

  it('matches a category in any case and returns its canonical name', () => {
    expect(listTransactionsInput.parse({ ...RANGE, category: 'food & DRINK' }).category).toBe('Food & Drink');
  });

  it('lists the valid names for an unknown category', () => {
    const [message] = messagesOf(listTransactionsInput, { ...RANGE, category: 'Travel' });
    for (const name of CANONICAL_CATEGORIES) expect(message).toContain(name);
  });

  it('trims the search text before measuring it', () => {
    expect(listTransactionsInput.parse({ ...RANGE, search: `  ${'a'.repeat(100)}  ` }).search).toBe('a'.repeat(100));
  });

  it.each([
    ['blank', '   '],
    ['over 100 characters', 'a'.repeat(101)],
  ])('rejects a search that is %s', (_, search) => {
    expect(messagesOf(listTransactionsInput, { ...RANGE, search })).toHaveLength(1);
  });
});
