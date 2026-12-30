import { PrismaClient, ReportStatus, ReportType } from "@generated/prisma/client";
import { deleteUnreferencedDetails } from "@lib/plaid/details/cleanup";
import { REPORT_CHANGED } from "@lib/reports/constants";
import { monthDateRange } from "@lib/reports/draftReport";
import { recomputeFrozenReportTotals } from "@lib/reports/recomputeFrozenReportTotals";
import { getAnnualBlockReason, getMergeBlockReason } from "@lib/reports/reportGuards";
import { saveApprovedReport } from "@lib/reports/saveApprovedReport";
import { saveOpenReport } from "@lib/reports/saveOpenReport";
import { sumRecurringTotals } from "@lib/reports/sumRecurringTotals";
import { sumReportTotals } from "@lib/reports/sumReportTotals";
import { toReportTransaction } from "@lib/reports/toReportTransaction";
import type {
  LoadedReport,
  RecurringReportInput,
  RecurringTransactionInput,
  ReportTransactionInput,
} from "@lib/validation/reportSchemas";
import { formatTransactions } from "utils/functions";

// `error` is always a fixed, client-safe string. Raw Prisma errors (query,
// meta, stack) are logged server-side and never returned. `status` is an
// optional HTTP status hint for routes when the failure is a client error.
export type PrismaResponse = {
  success: boolean;
  data?: any;
  error?: string;
  status?: number;
  // Machine-readable reason for a conflict (see @lib/reports/constants).
  code?: string;
};

export const getReports = async (prisma: PrismaClient, userEmail: string, recurring?: boolean) => {
  let response: PrismaResponse = {
    success: false,
  };

  let reports = [];

  try {

    if (recurring) {
      reports = await prisma.recurringReport.findMany({
        where: {
          user: {
            email: userEmail,
          },
        },
      });
    } else {
      reports = await prisma.report.findMany({
        where: {
          user: {
            email: userEmail,
          },
        },
      });
    }

    response = {
      success: true,
      data: reports,
    };
  } catch (error) {
    console.error("[getReports]", error);
    response = {
      success: false,
      error: "Failed to load reports",
    };
  }

  return response;
};

export const getRecurringTransactions = async (
  prisma: PrismaClient,
  userId: string,
  reportId: string
) => {
  let response: PrismaResponse = {
    success: false,
  };

  try {
    const transactions = await prisma.recurringReport.findUnique({
      where: { id: reportId, userId },
      select: {
        inflowTransactions: { where: { userId } },
        outflowTransactions: { where: { userId } },
      },
    });

    response = {
      success: true,
      data: transactions,
    };
  } catch (error) {
    console.error("[getRecurringTransactions]", error);
    response = {
      success: false,
      error: "Failed to load transactions",
    };
  }

  return response;
};

// Linked rows are filtered by user as well: owning the report does not prove that
// every row pointing at it is the user's.
export const getTransactions = async (
  prisma: PrismaClient,
  userId: string,
  reportType: ReportType,
  reportId: string
) => {
  let response: PrismaResponse = {
    success: false,
  };

  let transactions;

  try {
    if (reportType === ReportType.ANNUAL) {
      transactions = await prisma.report.findUnique({
        where: { id: reportId, userId },
        select: {
          childReports: {
            where: { userId },
            select: {
              transactions: { where: { userId } },
            },
          },
        },
      });
    } else {
      const report = await prisma.report.findUnique({
        where: { id: reportId, userId },
        select: {
          id: true,
          userId: true,
          status: true,
          month: true,
          year: true,
          transactions: { where: { userId } },
        },
      });

      // Pending monthly reports have no committed Transaction snapshot yet —
      // pull from SyncedTransaction by month/year and shape rows to match.
      const isPending =
        report &&
        (report.status === ReportStatus.DRAFT ||
          report.status === ReportStatus.PENDING_APPROVAL) &&
        report.month != null &&
        report.year != null;

      if (isPending) {
        const synced = await prisma.syncedTransaction.findMany({
          where: {
            userId: report.userId,
            userSoftDeleted: false,
            date: monthDateRange({ month: report.month!, year: report.year! }),
          },
        });

        transactions = {
          transactions: synced.map((row) => toReportTransaction(row, report.id)),
        };
      } else {
        transactions = report ? { transactions: report.transactions } : null;
      }
    }

    response = {
      success: true,
      data: transactions,
    };
  } catch (error) {
    console.error("[getTransactions]", error);
    response = {
      success: false,
      error: "Failed to load transactions",
    };
  }

  return response;
};

// Report totals are server-owned: they are recomputed from the persisted
// Transaction rows, so totals a client might send are never stored.
export const createReport = async (
  prisma: PrismaClient,
  transactions: ReportTransactionInput[],
  reportName: string,
  userEmail: string
): Promise<PrismaResponse> => {
  try {
    const user = await prisma.user.findUnique({
      where: {
        email: userEmail,
      },
      select: {
        id: true,
      },
    });

    if (!user) {
      return { success: false, error: "User not found", status: 404 };
    }

    const formattedTransactions = formatTransactions(transactions, user.id);

    await prisma.$transaction(
      async (tx) => {
        const created = await tx.report.create({
          data: {
            reportName,
            approvedAt: new Date(),
            userId: user.id,
            transactions: {
              create: formattedTransactions,
            },
          },
          select: { id: true },
        });

        await recomputeFrozenReportTotals(created.id, tx);
      },
      { timeout: 30000 }
    );

    return { success: true };
  } catch (error) {
    console.error("[createReport]", error);
    return { success: false, error: "Failed to create report" };
  }
};

// Copies named fields only: an id, userId or report id in a client row must never
// reach the insert.
const toRecurringRow = (transaction: RecurringTransactionInput, userId: string) => ({
  userId,
  account_id: transaction.account_id,
  stream_id: transaction.stream_id,
  description: transaction.description,
  amount: transaction.amount,
  last_date: transaction.last_date,
  frequency: transaction.frequency,
});

// Totals are computed here from the rows; totals a client might send are ignored.
export const createRecurringReport = async (
  prisma: PrismaClient,
  report: RecurringReportInput,
  reportName: string,
  userEmail: string
): Promise<PrismaResponse> => {
  try {
    const user = await prisma.user.findUnique({
      where: {
        email: userEmail,
      },
      select: {
        id: true,
      },
    });

    if (!user) {
      return { success: false, error: "User not found", status: 404 };
    }

    const { inflowTransactions, outflowTransactions } = report;

    await prisma.$transaction(async (tx) => {
      const createdReport = await tx.recurringReport.create({
        data: {
          reportName,
          ...sumRecurringTotals(report),
          userId: user.id,
        },
      });

      await tx.recurringTransaction.createMany({
        data: inflowTransactions.map((transaction) => ({
          ...toRecurringRow(transaction, user.id),
          inflowReportId: createdReport.id,
        })),
      });

      await tx.recurringTransaction.createMany({
        data: outflowTransactions.map((transaction) => ({
          ...toRecurringRow(transaction, user.id),
          outflowReportId: createdReport.id,
        })),
      });
    });

    return { success: true };
  } catch (error) {
    console.error("[createRecurringReport]", error);
    return { success: false, error: "Failed to create report" };
  }
};

export const deleteRecurringReport = async (
  prisma: PrismaClient,
  reportId: string,
  userEmail: string
): Promise<PrismaResponse> => {
  try {
    const report = await prisma.recurringReport.findFirst({
      where: { id: reportId, user: { email: userEmail } },
      select: { userId: true },
    });

    if (!report) {
      return { success: false, error: "Report not found", status: 404 };
    }

    const { userId } = report;

    // The FKs are ON DELETE SET NULL, so remove the rows explicitly or they'd be orphaned.
    await prisma.$transaction([
      prisma.recurringTransaction.deleteMany({
        where: { userId, OR: [{ inflowReportId: reportId }, { outflowReportId: reportId }] },
      }),
      prisma.recurringReport.deleteMany({ where: { id: reportId, userId } }),
    ]);

    return { success: true };
  } catch (error) {
    console.error("[deleteRecurringReport]", error);
    return { success: false, error: "Failed to delete report" };
  }
};

export const deleteReport = async (
  prisma: PrismaClient,
  reportId: string,
  userEmail: string
): Promise<PrismaResponse> => {
  let response: PrismaResponse = {
    success: false,
  };

  try {
    const { userId } = await prisma.report.delete({
      where: {
        id: reportId,
        AND: {
          user: {
            email: userEmail,
          },
        },
      },
      select: { userId: true },
    });

    await deleteUnreferencedDetails(userId).catch((error) =>
      console.error("[deleteReport] details cleanup failed for user=%s report=%s:", userId, reportId, error)
    );

    response = {
      success: true,
    };
  } catch (error) {
    console.error("[deleteReport]", error);
    response = {
      success: false,
      error: "Failed to delete report",
    };
  }

  return response;
};

const REPORT_CHANGED_RESPONSE: PrismaResponse = {
  success: false,
  error: "This report changed since it was opened. Reload the page and try again.",
  status: 409,
  code: REPORT_CHANGED,
};

// Thrown to roll back a save whose report changed since the page loaded it.
class ReportChangedError extends Error {}

// `loaded`: the report as the edit page got it, or null when the page did not say
// (a tab opened before a deploy). It decides what counts as a user edit, so
// nothing is saved without it.
export const updateReport = async (
  prisma: PrismaClient,
  transactions: ReportTransactionInput[],
  reportId: string,
  reportName: string,
  userEmail: string,
  loaded: LoadedReport | null
): Promise<PrismaResponse> => {
  try {
    const user = await prisma.user.findUnique({
      where: { email: userEmail },
      select: { id: true },
    });

    if (!user) {
      return { success: false, error: "User not found" };
    }

    const report = await prisma.report.findUnique({
      where: { id: reportId },
      select: { userId: true, status: true, reportType: true, month: true, year: true },
    });

    if (!report || report.userId !== user.id) {
      return { success: false, error: "Report not found", status: 404 };
    }

    // Annual reports own no Transaction rows (they belong to the monthly
    // children), so saving one would copy the children's rows onto it.
    if (report.reportType === ReportType.ANNUAL) {
      return { success: false, error: "Annual reports cannot be edited", status: 400 };
    }

    // DRAFT -> PENDING_APPROVAL is not a conflict: both keep their rows in
    // SyncedTransaction. Approval is, because it freezes them.
    const wasApproved = loaded?.status === ReportStatus.APPROVED;
    const isApproved = report.status === ReportStatus.APPROVED;
    if (!loaded || wasApproved !== isApproved) return REPORT_CHANGED_RESPONSE;

    const { month, year } = report;
    const save = { reportId, userId: user.id, reportName, transactions };

    await prisma.$transaction(
      async (tx) => {
        let saved = false;
        if (isApproved) {
          saved = await saveApprovedReport(tx, { ...save, loadedUpdatedAt: loaded.updatedAt });
        } else if (month != null && year != null) {
          saved = await saveOpenReport(tx, { ...save, target: { month, year }, loaded });
        }
        if (!saved) throw new ReportChangedError();
      },
      { timeout: 30000 }
    );

    // Only the save of an approved report deletes rows.
    if (isApproved) {
      await deleteUnreferencedDetails(user.id).catch((error) =>
        console.error("[updateReport] details cleanup failed for user=%s report=%s:", user.id, reportId, error)
      );
    }

    return { success: true };
  } catch (error) {
    if (error instanceof ReportChangedError) return REPORT_CHANGED_RESPONSE;

    console.error("[updateReport]", error);
    return { success: false, error: "Failed to update report" };
  }
};

export const mergeReports = async (
  prisma: PrismaClient,
  reportId_1: string,
  reportId_2: string,
  userEmail: string
): Promise<PrismaResponse> => {
  try {
    const user = await prisma.user.findUnique({
      where: {
        email: userEmail,
      },
      select: {
        id: true,
      },
    });

    if (!user) {
      return { success: false, error: "User not found", status: 404 };
    }

    // Ownership gate: both ids must belong to this user before anything moves.
    const owned = await prisma.report.findMany({
      where: { id: { in: [reportId_1, reportId_2] }, userId: user.id },
      select: { id: true, status: true, reportType: true },
    });

    const blocked = getMergeBlockReason(reportId_1, reportId_2, owned);
    if (blocked) {
      return { success: false, error: blocked.error, status: blocked.status };
    }

    const merged = await prisma.$transaction(
      async (tx) => {
        // Report rows first, see lockReport.
        const { count } = await tx.report.updateMany({
          where: { id: { in: [reportId_1, reportId_2] }, userId: user.id, status: ReportStatus.APPROVED },
          data: { updatedAt: new Date() },
        });
        if (count !== 2) return false;

        // Move the second report's rows onto the first.
        await tx.$executeRaw`
          UPDATE "Transaction"
          SET "reportId" = ${reportId_1}
          WHERE "reportId" = ${reportId_2} AND "userId" = ${user.id}`;

        // Delete duplicate transactions, keeping the first instance for each transaction_id
        await tx.$executeRaw`
          DELETE FROM "Transaction"
          WHERE "id" IN (
            SELECT "id"
            FROM (
              SELECT "id",
                    ROW_NUMBER() OVER (PARTITION BY "transaction_id" ORDER BY "createdAt", "id") AS row_number
              FROM "Transaction"
              WHERE "reportId" = ${reportId_1} AND "userId" = ${user.id}
            ) duplicates
            WHERE duplicates.row_number > 1
          )`;

        // Same per-category math as every other frozen-report write.
        await recomputeFrozenReportTotals(reportId_1, tx);

        // Delete the now-empty second report
        await tx.report.delete({ where: { id: reportId_2, userId: user.id } });
        return true;
      },
      { timeout: 30000 }
    );

    if (!merged) return { success: false, error: "Report not found", status: 404 };
    return { success: true };
  } catch (error) {
    console.error("[mergeReports]", error);
    return { success: false, error: "Failed to merge reports" };
  }
};

// Totals come from the caller's own monthly Report rows, never from the
// request body.
export const createAnnualReport = async (
  prisma: PrismaClient,
  monthlyReportIds: string[],
  annualReportName: string,
  userEmail: string
): Promise<PrismaResponse> => {
  try {
    const user = await prisma.user.findUnique({
      where: { email: userEmail },
      select: { id: true },
    });

    if (!user) {
      return { success: false, error: "User not found", status: 404 };
    }

    const ids = [...new Set(monthlyReportIds)];
    const monthlyReports = await prisma.report.findMany({
      where: {
        id: { in: ids },
        userId: user.id,
        reportType: ReportType.MONTHLY,
        // Open months have no frozen rows yet and their totals still change.
        status: ReportStatus.APPROVED,
      },
    });

    const blocked = getAnnualBlockReason(
      ids,
      monthlyReports.map((r) => r.id)
    );
    if (blocked) {
      return { success: false, error: blocked.error, status: blocked.status };
    }

    const annualReport = await prisma.report.create({
      data: {
        reportName: annualReportName,
        reportType: ReportType.ANNUAL,
        approvedAt: new Date(),
        user: { connect: { id: user.id } },
        childReports: {
          connect: ids.map((id) => ({ id })),
        },
        ...sumReportTotals(monthlyReports),
      },
    });

    return { success: true, data: annualReport };
  } catch (error) {
    console.error("[createAnnualReport]", error);
    return { success: false, error: "Failed to create annual report" };
  }
};
