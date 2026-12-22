import React from "react";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getWebSession } from "@lib/auth/getWebSession";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import { getHomeSummary } from "./data";
import { getFirstName } from "./helpers";
import { HomeGreeting } from "./HomeGreeting";
import { ActionItems } from "./ActionItems";
import { MonthGlance } from "./MonthGlance";
import { JumpBackIn } from "./JumpBackIn";
import { EmptyState } from "./EmptyState";

export const Content = async () => {
  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const [session, summary] = await Promise.all([getWebSession(), getHomeSummary(user.id)]);
  const firstName = getFirstName(session?.user?.name);

  // First-run: no linked accounts yet — show the connect CTA, never a dead grid.
  if (summary.accountCount === 0) {
    return <EmptyState firstName={firstName} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <HomeGreeting firstName={firstName} />
      <ActionItems
        pendingReports={summary.pendingReports}
        exceededBudgets={summary.exceededBudgets}
      />
      <MonthGlance month={summary.month} />
      <JumpBackIn />
    </div>
  );
};
