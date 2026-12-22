import { Suspense } from "react";
import InsightsPageComponent from "@components/InsightsPage/InsightsPage";
import PageLoadError from "@components/LoadError/PageLoadError";
import PageLoader from "@components/PageLoader/PageLoader";
import { getInsightsData } from "./_utils/getInsightsData";
import type { InsightsSearchParams } from "./_utils/types";

interface InsightsPageProps {
  searchParams: Promise<InsightsSearchParams>;
}

async function InsightsLoader({ searchParams }: InsightsPageProps) {
  const insights = await getInsightsData(await searchParams);

  if (insights.status === "unauthorized") {
    return <p className="text-danger">Please sign in to view insights.</p>;
  }

  if (insights.status === "error") {
    return <PageLoadError message="We couldn't load your insights." />;
  }

  return <InsightsPageComponent years={insights.earliestYear} report={insights.report} />;
}

export default function InsightsPage({ searchParams }: InsightsPageProps) {
  return (
    <Suspense fallback={<PageLoader />}>
      <InsightsLoader searchParams={searchParams} />
    </Suspense>
  );
}
