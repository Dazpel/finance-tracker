"use client";

import React from "react";
import LoadError from "@components/LoadError/LoadError";
import PageLoader from "@components/PageLoader/PageLoader";
import RecurringTransactionsTable from "@components/RecurringTransactionsTable/RecurringTransactionsTable";
import { useQuery } from "@tanstack/react-query";
import type { RecurringReportSummary } from "@lib/reports/ownedReports/types";
import { formatCreatedDate } from "utils/functions";
import { fetchRecurringTransactions } from "./_utils/api";

const noop = () => {};

export default function RecurringDetailsPage({ report }: { report: RecurringReportSummary }) {
  const { reportName, createdAt, id, inflow, outflow } = report;

  const { isPending, isError, isFetching, data, refetch } = useQuery({
    queryKey: ["recurringTransactionsData", id],
    queryFn: () => fetchRecurringTransactions(id),
  });

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-xl font-semibold mb-4">Details</h3>
      <div className="flex flex-col gap-2">
        <p className="font-bold">
          Report Name: <span className="font-normal">{reportName}</span>
        </p>
        <p className="font-bold">
          Created At:{" "}
          <span className="font-normal">{formatCreatedDate(createdAt)}</span>
        </p>
        {isError && (
          <LoadError
            message="Could not load the transactions."
            onRetry={refetch}
            isRetrying={isFetching}
          />
        )}
        {isPending && <PageLoader />}
        <div className="flex flex-col gap-4">
          {data && data.outflowTransactions.length > 0 && (
            <div className="flex flex-col gap-4 mt-2">
              <p className="font-bold">
                Monthly outflows: <span className="font-normal">{outflow}</span>
              </p>
              <RecurringTransactionsTable
                transactions={data.outflowTransactions}
                onUpdate={noop}
                onEdit={noop}
                tableMode="view"
                flowType="outflows"
              />
            </div>
          )}
          {data && data.inflowTransactions.length > 0 && (
            <div className="flex flex-col gap-4 mt-8">
              <p className="font-bold">
                Monthly inflows: <span className="font-normal">{inflow}</span>
              </p>
              <RecurringTransactionsTable
                transactions={data.inflowTransactions}
                onUpdate={noop}
                onEdit={noop}
                tableMode="view"
                flowType="inflows"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
