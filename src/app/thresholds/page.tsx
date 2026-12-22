import { Suspense } from "react";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { EXPENSE_KEYS } from "@lib/notifications/expenseKeys";
import { getExpenseThresholds } from "@lib/notifications/getExpenseThresholds";
import { ThresholdsTable } from "@components/ThresholdsTable";
import type { ThresholdValues } from "@components/ThresholdsTable/types";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import PageLoader from "@components/PageLoader/PageLoader";

async function ThresholdsLoader() {
  // Signed-out visitors never get here: the proxy already sent them to sign-in.
  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const thresholds = await getExpenseThresholds(user.id);
  const initialThresholds = Object.fromEntries(
    EXPENSE_KEYS.map((key) => [key, thresholds[key]])
  ) as ThresholdValues;

  return <ThresholdsTable initialThresholds={initialThresholds} />;
}

export default function ThresholdsPage() {
  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold">Spending Thresholds</h1>
        <p className="text-sm text-default-500 mt-1">
          Set monthly spending limits per category. Get notified at 70%, 100%, and over budget.
          Set a category to <span className="font-mono">$0</span> to disable alerts for it.
        </p>
      </div>
      <Suspense fallback={<PageLoader />}>
        <ThresholdsLoader />
      </Suspense>
    </div>
  );
}
