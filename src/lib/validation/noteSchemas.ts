import { z } from 'zod';

export const NOTE_TITLE_MAX_LENGTH = 200;
export const NOTE_CONTENT_MAX_LENGTH = 20_000;

// Notes are plain text and rendered as text (never as HTML), so they are stored
// verbatim. Escaping or sanitizing here would corrupt input like "A & B".
export const NoteBodySchema = z.object({
  title: z.string().trim().min(1).max(NOTE_TITLE_MAX_LENGTH),
  content: z.string().trim().min(1).max(NOTE_CONTENT_MAX_LENGTH),
});
