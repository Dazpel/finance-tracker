import { createHash } from 'node:crypto';
import { z } from 'zod';
import { MAX_CURSOR_LENGTH } from './constants';

/** The inputs that decide which rows are listed and in what order. */
type CursorQuery = { start_date: string; end_date: string; category?: string; search?: string };

const cursorContent = z.object({ offset: z.number().int().min(0), fingerprint: z.string() });

const fingerprintOf = ({ start_date, end_date, category, search }: CursorQuery) =>
  createHash('sha256')
    .update(JSON.stringify([start_date, end_date, category ?? null, search ?? null]))
    .digest('base64url')
    .slice(0, 16);

export const encodeCursor = (offset: number, query: CursorQuery) =>
  Buffer.from(JSON.stringify({ offset, fingerprint: fingerprintOf(query) })).toString('base64url');

/** The offset in the cursor, or null when the cursor is malformed, too long or was made for another query. */
export function decodeCursor(cursor: string, query: CursorQuery): number | null {
  if (cursor.length > MAX_CURSOR_LENGTH) return null;
  try {
    const { offset, fingerprint } = cursorContent.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
    return fingerprint === fingerprintOf(query) ? offset : null;
  } catch {
    return null;
  }
}
