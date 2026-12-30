import prisma from '@lib/prisma/prismaClient';
import { deleteUnreferencedDetailsSql } from './unreferencedDetailsSql';

// Deletes every detail row of the user that no synced row and no report row still uses, so it
// also repairs what an earlier failed cleanup left. Call it after those rows were deleted.
export const deleteUnreferencedDetails = async (userId: string): Promise<void> => {
  await prisma.$executeRaw`${deleteUnreferencedDetailsSql(userId)}`;
};
