"use server";

import prisma from "@lib/prisma/prismaClient";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { Transaction } from "@generated/prisma/browser";
import { DateRangeSchema } from "./_utils/schemas";

interface DateRange {
  start: string;
  end: string;
}

// Every export of this file is a public endpoint: authenticate, validate the
// arguments (the types are not enforced at runtime) and scope by user id.
export const getTransactionsByDateRange = async (
  range: DateRange
): Promise<{
  success: boolean;
  data?: Array<Transaction>;
  error?: string;
}> => {
  try {
    const user = await getAuthorizedSessionUser();

    if (!user) {
      return {
        success: false,
        error: "User not authenticated",
      };
    }

    const parsed = DateRangeSchema.safeParse(range);

    if (!parsed.success) {
      return {
        success: false,
        error: "Invalid date range",
      };
    }

    // Fetch transactions within the date range for the logged user
    const transactions = await prisma.transaction.findMany({
      where: {
        userId: user.id,
        date: {
          gte: parsed.data.start,
          lte: parsed.data.end,
        },
      },
      orderBy: {
        date: "desc",
      },
    });

    return {
      success: true,
      data: transactions,
    };
  } catch (error) {
    console.error("Error fetching transactions by date range:", error);
    return {
      success: false,
      error: "Failed to fetch transactions",
    };
  }
};
