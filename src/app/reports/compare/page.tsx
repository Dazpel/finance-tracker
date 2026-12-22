import { Suspense } from "react";
import { notFound } from "next/navigation";
import PageLoadError from "@components/LoadError/PageLoadError";
import PageLoader from "@components/PageLoader/PageLoader";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getOwnedReport } from "@lib/reports/ownedReports/getOwnedReport";
import CompareReportsPage from "./CompareReportsPage";

type PageProps = {
  searchParams: Promise<{
    reportId1?: string | string[];
    reportId2?: string | string[];
  }>;
};

async function CompareReportsLoader({ searchParams }: PageProps) {
  const { reportId1, reportId2 } = await searchParams;

  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  // Both reports must belong to the user.
  const [report1, report2] = await Promise.all([
    getOwnedReport(reportId1, user.id),
    getOwnedReport(reportId2, user.id),
  ]);
  if (!report1.success || !report2.success) {
    return <PageLoadError message="Could not load these reports." />;
  }
  if (!report1.data || !report2.data) notFound();

  return (
    <CompareReportsPage
      key={`${report1.data.id}:${report2.data.id}`}
      report1={report1.data}
      report2={report2.data}
    />
  );
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<PageLoader />}>
      <CompareReportsLoader searchParams={searchParams} />
    </Suspense>
  );
}
