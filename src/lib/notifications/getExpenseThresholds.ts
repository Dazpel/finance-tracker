import prisma from "@lib/prisma/prismaClient";

// Lazily creates the row if it doesn't exist (covers any race on the seed
// backfill). @default values populate the columns. `userId` must come from an
// authenticated user, never from request input.
export const getExpenseThresholds = (userId: string) =>
  prisma.expenseThreshold.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });
