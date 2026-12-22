import { randomUUID } from "crypto";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ReportType } from "@generated/prisma/browser";
import PageLoadError from "@components/LoadError/PageLoadError";
import PageLoader from "@components/PageLoader/PageLoader";
import Unauthorized from "@components/Unauthorized/Unauthorized";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import prisma from "@lib/prisma/prismaClient";
import { getTransactions } from "@lib/prisma/prismaFunctions";
import { getOwnedReport } from "@lib/reports/ownedReports/getOwnedReport";
import EditReportPage from "./EditReportPage";
import { toEditableTransactions } from "./_utils/toEditableTransactions";

type PageProps = {
  searchParams: Promise<{ reportId?: string | string[] }>;
};

const LOAD_ERROR = "Could not load this report.";

async function EditReportLoader({ searchParams }: PageProps) {
  const { reportId } = await searchParams;

  const user = await getAuthorizedSessionUser();
  if (!user) return <Unauthorized />;

  const report = await getOwnedReport(reportId, user.id);
  if (!report.success) return <PageLoadError message={LOAD_ERROR} />;
  if (!report.data) notFound();

  const { id, reportType } = report.data;
  // An annual report only groups monthly reports; those are what can be edited.
  if (reportType === ReportType.ANNUAL) notFound();

  const transactions = await getTransactions(prisma, user.id, reportType, id);
  if (!transactions.success) return <PageLoadError message={LOAD_ERROR} />;
  if (!transactions.data) notFound();

  // The editor copies the transactions into its undo history, so every server
  // load needs a new editor. A synced transaction does not touch the report
  // row, so a key made from the report could keep an outdated copy.
  return (
    <EditReportPage
      key={randomUUID()}
      report={report.data}
      initialTransactions={toEditableTransactions(transactions.data)}
    />
  );
}

export default function Page({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<PageLoader />}>
      <EditReportLoader searchParams={searchParams} />
    </Suspense>
  );
}
