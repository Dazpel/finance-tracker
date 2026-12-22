import { Suspense } from "react";
import { notFound } from "next/navigation";
import PageLoadError from "@components/LoadError/PageLoadError";
import PageLoader from "@components/PageLoader/PageLoader";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getOwnedReport } from "@lib/reports/ownedReports/getOwnedReport";
import ReportDetailsPage from "./ReportDetailsPage";

type PageProps = {
  searchParams: Promise<{ reportId?: string | string[] }>;
};

async function ReportDetailsLoader({ searchParams }: PageProps) {
  const { reportId } = await searchParams;

  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const report = await getOwnedReport(reportId, user.id);
  if (!report.success) return <PageLoadError message="Could not load this report." />;
  if (!report.data) notFound();

  // Not keyed by version: a refresh after a TOTALS_CHANGED conflict has to reach
  // the open approve dialog. The page drops its loaded transactions itself.
  return <ReportDetailsPage key={report.data.id} report={report.data} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<PageLoader />}>
      <ReportDetailsLoader searchParams={searchParams} />
    </Suspense>
  );
}
