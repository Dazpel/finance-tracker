import { describe, expect, it, vi } from 'vitest';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { toListedTransaction, toSummaryGroup, toToolError, toToolResult, truncateText } from './serialize';
import { effectiveRow } from './testing/fixtures';

const LONG = 'x'.repeat(250);
const CUT = 'x'.repeat(200);

describe('truncateText', () => {
  it('cuts text to 200 characters and leaves shorter text alone', () => {
    expect(truncateText(LONG)).toBe(CUT);
    expect(truncateText(CUT)).toBe(CUT);
  });

  it('does not cut a character in half', () => {
    expect(truncateText(`${'x'.repeat(199)}😀😀`)).toBe(`${'x'.repeat(199)}😀`);
  });
});

describe('toListedTransaction', () => {
  it('returns only the listed fields', () => {
    const row = effectiveRow(1, { merchant: 'Corner Shop', institution: 'Test Bank', pending: true, amount: 12.5 });

    expect(toListedTransaction(row)).toEqual({
      date: '2026-11-10',
      name: 'Purchase 1',
      merchant: 'Corner Shop',
      amount: 12.5,
      kind: 'expense',
      category: 'Groceries',
      institution: 'Test Bank',
      pending: true,
    });
  });

  it.each([
    ['expense', 'Groceries', 10],
    ['refund', 'Groceries', -10],
    ['income', 'Revenue', -10],
  ])('gives a positive amount and the kind %s', (kind, category, amount) => {
    expect(toListedTransaction(effectiveRow(1, { category, amount }))).toMatchObject({ kind, amount: 10 });
  });

  it('cuts the text that comes from banks', () => {
    const row = effectiveRow(1, { name: LONG, merchant: LONG, institution: LONG });

    expect(toListedTransaction(row)).toMatchObject({ name: CUT, merchant: CUT, institution: CUT });
  });

  it('returns null for an unknown merchant and institution', () => {
    expect(toListedTransaction(effectiveRow(1, { merchant: ' ' }))).toMatchObject({
      merchant: null,
      institution: null,
    });
  });
});

describe('toSummaryGroup', () => {
  it('cuts a long key and labels an empty one', () => {
    expect(toSummaryGroup({ key: LONG, amount: 5, count: 1 })).toEqual({ key: CUT, amount: 5, count: 1 });
    expect(toSummaryGroup({ key: '', amount: 5, count: 1 }).key).toBe('Unknown');
  });
});

describe('tool results', () => {
  it('sends the same data as structured content and as text', () => {
    expect(toToolResult({ a: 1 })).toEqual({
      structuredContent: { a: 1 },
      content: [{ type: 'text', text: '{"a":1}' }],
    });
  });

  it('marks an error', () => {
    expect(toToolError('No')).toEqual({ isError: true, content: [{ type: 'text', text: 'No' }] });
  });
});
