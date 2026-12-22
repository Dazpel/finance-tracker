"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import ReportsTable from "@components/ReportsTable/ReportsTable";
import FullScreenOverlay from "@components/Loader/Loader";
import LoadError from "@components/LoadError/LoadError";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import PageLoader from "@components/PageLoader/PageLoader";
import { useNavigateWithPending } from "@hooks/useNavigateWithPending";
import { fetchJson } from "utils/fetchJson";
import { ReportDataDTO } from "utils/types";
import { ReportType, ReportStatus } from "@generated/prisma/browser";

export default function ReportsPage() {
  const { navigate, isPending: isNavigating } = useNavigateWithPending();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState("");
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  const { isPending, isError, isFetching, data, refetch } = useQuery({
    queryKey: ["reportsData"],
    queryFn: async () => {
      const { reportData } = await fetchJson<{ reportData: ReportDataDTO[] }>(
        "/api/reports/getReports"
      );
      return reportData;
    },
  });

  const handleMutationSuccess = () => {
    setErrorMessage("");
    queryClient.invalidateQueries({ queryKey: ["reportsData"] });
    setSelectionResetKey((k) => k + 1);
    // Drops the server-rendered report pages kept for Back, which may show a
    // merged or deleted report.
    router.refresh();
  };

  const deleteMutation = useMutation({
    mutationFn: (reportId: string) =>
      fetchJson("/api/prisma/reports/delete", {
        method: "POST",
        body: JSON.stringify({ reportId }),
      }),
    onSuccess: handleMutationSuccess,
    onError: () => setErrorMessage("Could not delete the report. Please try again."),
  });

  const mergeMutation = useMutation({
    mutationFn: (body: { reportId_1: string; reportId_2: string }) =>
      fetchJson("/api/prisma/reports/merge", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: handleMutationSuccess,
    onError: () => setErrorMessage("Could not merge the reports. Please try again."),
  });

  const createAnnualMutation = useMutation({
    // Totals are summed server-side from the selected monthly reports.
    mutationFn: (body: { reportIds: string[]; reportName: string }) =>
      fetchJson("/api/prisma/reports/create-anual", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: handleMutationSuccess,
    onError: () => setErrorMessage("Could not create the annual report. Please try again."),
  });

  const handleOnEdit = (reportId: string): void =>
    navigate(`/reports/edit?reportId=${reportId}`);

  const handleOnView = (reportId: string): void =>
    navigate(`/reports/details?reportId=${reportId}`);

  const handleOnCompare = (reportId1: string, reportId2: string): void =>
    navigate(`/reports/compare?reportId1=${reportId1}&reportId2=${reportId2}`);

  const handleOnInsights = (reportId: string, reportType: string): void =>
    navigate(`/insights?reportId=${reportId}&reportType=${reportType}`);

  const handleOnDelete = async (reportId: string): Promise<void> => {
    try {
      await deleteMutation.mutateAsync(reportId);
    } catch {
      // Error handled in onError
    }
  };

  const handleMerge = async (
    reportId_1: string,
    reportId_2: string
  ): Promise<void> => {
    try {
      await mergeMutation.mutateAsync({ reportId_1, reportId_2 });
    } catch {
      // Error handled in onError
    }
  };

  const isApproved = (report: ReportDataDTO) =>
    !report.status || report.status === ReportStatus.APPROVED;

  const filterPendingReports = (reports: ReportDataDTO[]) => {
    return reports.filter(
      (report) =>
        report.reportType === ReportType.MONTHLY && !isApproved(report)
    );
  };

  const filterMonthlyReports = (reports: ReportDataDTO[]) => {
    return reports.filter(
      (report) =>
        report.reportType === ReportType.MONTHLY && isApproved(report)
    );
  };

  const filterAnualReports = (reports: ReportDataDTO[]) => {
    return reports.filter((report) => report.reportType === ReportType.ANNUAL);
  };

  const handleAnualReport = async (
    reportIds: string[],
    reportName: string,
    reports: ReportDataDTO[]
  ): Promise<void> => {
    try {
      await createAnnualMutation.mutateAsync({ reportIds, reportName });
    } catch {
      // Error handled in onError
    }
  };

  return (
    <>
      {isPending && <PageLoader />}
      {isError && (
        <LoadError
          message="Could not load your reports."
          onRetry={refetch}
          isRetrying={isFetching}
        />
      )}
      {errorMessage && <p role="alert" className="text-danger">{errorMessage}</p>}
      {data && (
        <div className="flex flex-col gap-4">
          {filterPendingReports(data).length > 0 && (
            <>
              <h3 className="text-xl font-semibold">Pending Review</h3>
              <p className="text-sm text-default-500 -mt-2">
                Auto-generated from your Plaid transactions. Review and approve once the month has ended.
              </p>
              <ReportsTable
                reportData={filterPendingReports(data).reverse()}
                handleOnEdit={handleOnEdit}
                handleOnView={handleOnView}
                handleOnCompare={handleOnCompare}
                handleOnDelete={handleOnDelete}
                handleAnnualReport={handleAnualReport}
                handleMerge={handleMerge}
                handleOnInsights={handleOnInsights}
                disableHeader
                isDeletePending={deleteMutation.isPending}
                isMergePending={mergeMutation.isPending}
                isCreateAnnualPending={createAnnualMutation.isPending}
                selectionResetKey={selectionResetKey}
              />
              <h3 className="text-xl font-semibold mt-4">Monthly Reports</h3>
            </>
          )}
          <ReportsTable
            reportData={filterMonthlyReports(data).reverse()}
            handleOnEdit={handleOnEdit}
            handleOnView={handleOnView}
            handleOnCompare={handleOnCompare}
            handleOnDelete={handleOnDelete}
            handleAnnualReport={handleAnualReport}
            handleMerge={handleMerge}
            handleOnInsights={handleOnInsights}
            showCreateAnnualReportHeader
            isDeletePending={deleteMutation.isPending}
            isMergePending={mergeMutation.isPending}
            isCreateAnnualPending={createAnnualMutation.isPending}
            selectionResetKey={selectionResetKey}
          />
          <h3 className="text-xl font-semibold mt-4">Annual Reports</h3>
          <ReportsTable
            reportType="anual"
            reportData={filterAnualReports(data).reverse()}
            handleOnEdit={handleOnEdit}
            handleOnView={handleOnView}
            handleOnCompare={handleOnCompare}
            handleOnDelete={handleOnDelete}
            handleMerge={handleMerge}
            handleAnnualReport={handleAnualReport}
            handleOnInsights={handleOnInsights}
            disableHeader
            isDeletePending={deleteMutation.isPending}
            isMergePending={mergeMutation.isPending}
            isCreateAnnualPending={createAnnualMutation.isPending}
            selectionResetKey={selectionResetKey}
          />
        </div>
      )}
      {isNavigating && <FullScreenOverlay />}
    </>
  );
}
