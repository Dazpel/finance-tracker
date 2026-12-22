import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ReportInsights } from "../../app/insights/_utils/types";

// Every server render sends a new report object, so meeting the same object again
// means the router restored an old page: hidden and shown again, or remounted from
// its back/forward cache. Module scope, because a remount loses component state.
const shownReports = new WeakSet<ReportInsights>();

// The report may have been edited while the user was away, so a restored page asks
// the server for it again. A fresh navigation already carries new data and does not.
export function useRefreshReportOnReturn(report?: ReportInsights): boolean {
  const router = useRouter();
  const [isRefreshing, startRefresh] = useTransition();

  useEffect(() => {
    if (!report) return;
    if (!shownReports.has(report)) {
      shownReports.add(report);
      return;
    }
    startRefresh(() => router.refresh());
  }, [report, router]);

  return isRefreshing;
}
