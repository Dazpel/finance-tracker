import { z } from 'zod';
import { ReportType } from '@generated/prisma/browser';

export const ReportTypeSchema = z.enum(ReportType);

// Transaction dates are stored as 'YYYY-MM-DD', so they compare as strings.
export const DateRangeSchema = z
  .object({ start: z.iso.date(), end: z.iso.date() })
  .refine(({ start, end }) => start <= end);
