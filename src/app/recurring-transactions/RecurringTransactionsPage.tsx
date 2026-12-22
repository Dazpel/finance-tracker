"use client";

import React from "react";
import FullScreenOverlay from "@components/Loader/Loader";
import LoadError from "@components/LoadError/LoadError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import PageLoader from "@components/PageLoader/PageLoader";
import RecurringReportsTable from "@components/RecurringReportsTable/RecurringReportsTable";
import { Button } from "@heroui/react";
import { useNavigateWithPending } from "@hooks/useNavigateWithPending";
import { useToast } from "@hooks/useToast";
import { fetchJson } from "utils/fetchJson";
import { RecurringReportDataDTO } from "utils/types";

export type FlowType = "inflows" | "outflows";

function RecurringTransactionsPage() {
  const queryClient = useQueryClient();
  const { errorToast } = useToast();
  const { navigate, isPending: isNavigating } = useNavigateWithPending();

  const { isPending, isError, isFetching, data, refetch } = useQuery({
    queryKey: ["recurringReportsData"],
    queryFn: async () => {
      const { reportData } = await fetchJson<{ reportData: RecurringReportDataDTO[] }>(
        "/api/reports/getReports?recurring=true"
      );
      return reportData;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (reportId: string) =>
      fetchJson("/api/prisma/recurringReports/delete", {
        method: "POST",
        body: JSON.stringify({ reportId }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["recurringReportsData"] }),
    onError: () => errorToast("Error deleting report"),
  });

  const handleOnView = (reportId: string): void =>
    navigate(`/recurring-transactions/details?reportId=${reportId}`);

  const handleOnDelete = async (reportId: string): Promise<void> => {
    try {
      await deleteMutation.mutateAsync(reportId);
    } catch {
      // Error handled in onError
    }
  };

  return (
    <>
      {isPending && <PageLoader />}
      {!isPending && (
        <div className="flex flex-col gap-4">
          {isError && (
            <LoadError
              message="Could not load your recurring reports."
              onRetry={refetch}
              isRetrying={isFetching}
            />
          )}
          {data && (
            <RecurringReportsTable
              reportData={data}
              handleOnView={handleOnView}
              handleOnDelete={handleOnDelete}
            />
          )}
          <Button className="w-fit" onPress={() => navigate("/recurring-transactions/create")} color="primary">
            Create New Report
          </Button>
        </div>
      )}
      {(deleteMutation.isPending || isNavigating) && <FullScreenOverlay />}
    </>
  );
}

export default RecurringTransactionsPage;
