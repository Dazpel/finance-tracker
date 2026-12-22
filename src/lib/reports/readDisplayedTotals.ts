import { ApproveReportBodySchema } from '@lib/validation/reportSchemas';
import type { Totals } from './draftReport';

type DisplayedTotalsResult = { valid: true; totals?: Partial<Totals> } | { valid: false };

// Reads the optional body of an approve request. Installed mobile builds send no
// body at all; anything else must match the schema.
export const readDisplayedTotals = async (request: Request): Promise<DisplayedTotalsResult> => {
  try {
    const text = await request.text();
    if (!text.trim()) return { valid: true };

    const parsed = ApproveReportBodySchema.safeParse(JSON.parse(text));
    return parsed.success ? { valid: true, totals: parsed.data.displayedTotals } : { valid: false };
  } catch {
    return { valid: false };
  }
};
