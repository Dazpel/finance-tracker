import { z } from 'zod';

// Not a UUID: Plaid's transaction ids are opaque strings.
export const QuerySchema = z.object({
  transactionId: z.string().min(1).max(200),
});
