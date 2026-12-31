import * as React from "react";
import { Resend } from "resend";
import WeeklyReportEmail, {
  type WeeklyReportCategory,
} from "../emails/WeeklyReportEmail";
import { formatSpending } from "./formatSpending";

type SpendingBreakdown = {
    name: string;
    spending: number;
};

const fmtMoney = (n: number) =>
  `$${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const reportsUrl = (): string =>
  `${(process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(/\/$/, "")}/reports`;

// Resend's errors for a key it has already accepted: the same key with other
// totals, or the first request still in flight.
const ALREADY_SENT_ERRORS = new Set([
  "invalid_idempotent_request",
  "concurrent_idempotent_requests",
]);

// Caller in src/utils/functions.ts is currently commented out; left as a stub
// so the symbol still exists and can be re-enabled once the connection-update
// React Email component is built.
// export const sendUpdateAccountEmail = async (email: string) => { ... }

export const sendWeeklyReportEmail = async (
    email: string,
    spendingBreakdown: SpendingBreakdown[],
    expenses: number,
    revenue: number,
    periodLabel: string,
    idempotencyKey: string,
  ): Promise<boolean> => {
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      console.error("sendWeeklyReportEmail: missing RESEND_API_KEY or EMAIL_FROM");
      return false;
    }

    const resend = new Resend(process.env.RESEND_API_KEY);

    const categories: WeeklyReportCategory[] = spendingBreakdown.map((c) => ({
      name: c.name,
      amountFormatted: formatSpending(c.spending ?? 0, fmtMoney),
    }));

    console.log("-----------------------------------");
    console.log("------- Sending sendWeeklyReportEmail -------");
    console.log("-----------------------------------");

    try {
      const { error } = await resend.emails.send({
        from: process.env.EMAIL_FROM,
        to: email,
        subject: `Your spending so far — ${periodLabel}`,
        react: React.createElement(WeeklyReportEmail, {
          periodLabel,
          expensesFormatted: formatSpending(expenses, fmtMoney),
          revenueFormatted: fmtMoney(revenue),
          categories,
          reportsUrl: reportsUrl(),
        }),
      }, { idempotencyKey });
      if (error && !ALREADY_SENT_ERRORS.has(error.name)) {
        console.error("Resend error:", error);
        return false;
      }
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  };
