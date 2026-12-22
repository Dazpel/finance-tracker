import { Suspense } from "react";
import { notFound } from "next/navigation";
import PageLoadError from "@components/LoadError/PageLoadError";
import PageLoader from "@components/PageLoader/PageLoader";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { getOwnedRecurringReport } from "@lib/reports/ownedReports/getOwnedRecurringReport";
import RecurringDetailsPage from "./RecurringDetailsPage";

type PageProps = {
  searchParams: Promise<{ reportId?: string | string[] }>;
};

async function RecurringDetailsLoader({ searchParams }: PageProps) {
  const { reportId } = await searchParams;

  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const report = await getOwnedRecurringReport(reportId, user.id);
  if (!report.success) return <PageLoadError message="Could not load this report." />;
  if (!report.data) notFound();

  return <RecurringDetailsPage key={report.data.id} report={report.data} />;
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<PageLoader />}>
      <RecurringDetailsLoader searchParams={searchParams} />
    </Suspense>
  );
}
