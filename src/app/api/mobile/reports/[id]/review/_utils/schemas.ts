import { z } from 'zod';
import { CANONICAL_CATEGORIES } from '@lib/categories';
import { UuidSchema } from '@lib/validation/uuidSchemas';

export const BodySchema = z.object({
  ids: z.array(UuidSchema).min(1).max(200),
  shownCategory: z.enum(CANONICAL_CATEGORIES),
  category: z.enum(CANONICAL_CATEGORIES),
});
