import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor';

const QUERY = { start_date: '2026-11-01', end_date: '2026-11-30', category: 'Groceries', search: 'shop' };

const encodeJson = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const contentOf = (cursor: string) => JSON.parse(Buffer.from(cursor, 'base64url').toString());

describe('cursor', () => {
  it('returns the offset it was made with', () => {
    expect(decodeCursor(encodeCursor(50, QUERY), QUERY)).toBe(50);
  });

  it('is base64url text holding only an offset and a fingerprint', () => {
    const cursor = encodeCursor(50, QUERY);

    expect(cursor).toMatch(/^[\w-]+$/);
    expect(contentOf(cursor)).toEqual({ offset: 50, fingerprint: expect.any(String) });
  });

  it.each([
    ['start_date', { start_date: '2026-11-02' }],
    ['end_date', { end_date: '2026-11-29' }],
    ['category', { category: 'Car' }],
    ['no category', { category: undefined }],
    ['search', { search: 'other' }],
    ['no search', { search: undefined }],
  ])('is refused for a query with a different %s', (_, change) => {
    expect(decodeCursor(encodeCursor(50, QUERY), { ...QUERY, ...change })).toBeNull();
  });

  it.each([
    ['a random string', 'not-a-cursor'],
    ['an empty string', ''],
    ['JSON that is not an object', encodeJson(null)],
    ['a missing fingerprint', encodeJson({ offset: 50 })],
  ])('refuses %s', (_, cursor) => {
    expect(decodeCursor(cursor, QUERY)).toBeNull();
  });

  it.each([-1, 1.5, '50', null])('refuses the offset %s', (offset) => {
    const { fingerprint } = contentOf(encodeCursor(50, QUERY));

    expect(decodeCursor(encodeJson({ offset, fingerprint }), QUERY)).toBeNull();
  });

  it('refuses a cursor longer than 512 characters', () => {
    // Spaces after the JSON and one stray base64 character do not stop it from decoding, so only the length does.
    const longest = Buffer.from(JSON.stringify(contentOf(encodeCursor(50, QUERY))).padEnd(384)).toString('base64url');

    expect(longest).toHaveLength(512);
    expect(decodeCursor(longest, QUERY)).toBe(50);
    expect(decodeCursor(`${longest}A`, QUERY)).toBeNull();
  });
});
