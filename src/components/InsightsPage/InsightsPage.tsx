"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { getTransactionsByDateRange } from "../../app/insights/actions";
import type { ReportInsights } from "../../app/insights/_utils/types";
import { Transaction } from "@generated/prisma/browser";
import DateRangePicker, { DateRange } from "../DateRangePicker/DateRangePicker";
import LoadError from "../LoadError/LoadError";
import { today, getLocalTimeZone, parseDate } from "@internationalized/date";
import { Tabs, Tab, Chip, Button } from "@heroui/react";
import InsightsTabPlaceholder from "./InsightsTabPlaceholder";
import { useRefreshReportOnReturn } from "./useRefreshReportOnReturn";

// Loaded on demand to keep recharts out of the initial bundle. Browser only: the
// charts measure the DOM and the tables format dates in the user's timezone.
const CategoryDistributionTab = dynamic(() => import("./CategoryDistributionTab"), {
  ssr: false,
  loading: InsightsTabPlaceholder,
});
const BudgetAllocationTab = dynamic(() => import("./BudgetAllocationTab"), {
  ssr: false,
  loading: InsightsTabPlaceholder,
});

interface InsightsPageProps {
  years: number;
  report?: ReportInsights;
}

type TabKey = "category" | "budget";

// What the user did on top of the server-provided `report`. It only applies while
// that same report object is current, so newer server data always replaces it.
type Selection = { report?: ReportInsights } & (
  | { kind: "cleared" }
  | { kind: "range"; dates: DateRange; transactions: Transaction[] }
);

const NO_TRANSACTIONS: Transaction[] = [];

export default function InsightsPage({ years, report }: InsightsPageProps) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [failedRange, setFailedRange] = useState<{
    report?: ReportInsights;
    dates: DateRange;
  } | null>(null);
  const [isFetchingRange, setIsFetchingRange] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("category");
  const isRefreshing = useRefreshReportOnReturn(report);

  const isLoading = isFetchingRange || isRefreshing;
  const activeSelection = selection?.report === report ? selection : null;
  const activeFailedRange = failedRange?.report === report ? failedRange : null;
  const activeReport = !activeSelection && report?.status === "ok" ? report : null;
  const isReportNotFound = !activeSelection && report?.status === "not-found";

  const currentDateRange = activeSelection?.kind === "range" ? activeSelection.dates : null;
  const loadedTransactions =
    activeSelection?.kind === "range" ? activeSelection.transactions : activeReport?.transactions;
  const isLoaded = loadedTransactions !== undefined;
  const transactions = loadedTransactions ?? NO_TRANSACTIONS;
  const reportName = activeReport?.reportName;

  // Handle getting insights based on selected date range
  const handleGetInsights = async (dates: DateRange) => {
    setIsFetchingRange(true);
    try {
      const result = await getTransactionsByDateRange({
        start: dates.startDate,
        end: dates.endDate,
      });

      if (result.success && result.data) {
        setSelection({ report, kind: "range", dates, transactions: result.data });
        setFailedRange(null);
      } else {
        setFailedRange({ report, dates });
      }
    } catch (error) {
      console.error("Error fetching insights:", error);
      setFailedRange({ report, dates });
    }
    setIsFetchingRange(false);
  };

  // Clear report-based data and allow custom date selection
  const handleClearReport = () => {
    setSelection({ report, kind: "cleared" });
    setFailedRange(null);
  };

  // Derive effective date range for display
  const effectiveDateRange = useMemo(() => {
    if (currentDateRange) return currentDateRange;

    if (transactions.length > 0) {
      const dates = transactions.map((t) => new Date(t.date).getTime());
      const minDate = new Date(Math.min(...dates));
      const maxDate = new Date(Math.max(...dates));
      return {
        startDate: minDate.toISOString().split("T")[0],
        endDate: maxDate.toISOString().split("T")[0],
      };
    }

    return null;
  }, [currentDateRange, transactions]);

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Insights</h1>
        {reportName && (
          <Chip color="primary" variant="flat" size="lg">
            Report: {reportName}
          </Chip>
        )}
      </div>

      {/* Date Range Selection */}
      <div className="mb-6 flex flex-col sm:flex-row items-start sm:items-end gap-4">
        <DateRangePicker
          className="max-w-xs"
          label="Select dates"
          labelPlacement="outside"
          showMonthAndYearPickers
          maxValue={today(getLocalTimeZone())}
          minValue={parseDate(`${years}-01-01`)}
          onSubmit={handleGetInsights}
          buttonText="Get Insights"
          isLoading={isLoading}
        />
        {reportName && (
          <Button
            variant="flat"
            color="default"
            onPress={handleClearReport}
            size="md"
          >
            Clear Report Data
          </Button>
        )}
      </div>

      {activeFailedRange && (
        <div className="mb-4">
          <LoadError
            message="We couldn't load insights for those dates."
            onRetry={() => handleGetInsights(activeFailedRange.dates)}
            isRetrying={isLoading}
          />
        </div>
      )}

      {isReportNotFound && !isLoading && (
        <p role="alert" className="mb-4 text-danger">
          We couldn&apos;t find that report. You can still select a date range.
        </p>
      )}

      {/* Show insights only after data is loaded */}
      {isLoaded && transactions.length > 0 && (
        <Tabs
          aria-label="Insights tabs"
          selectedKey={activeTab}
          onSelectionChange={(key) => setActiveTab(key as TabKey)}
          color="primary"
          variant="underlined"
          classNames={{
            tabList: "gap-6 w-full relative rounded-none p-0 border-b border-divider",
            cursor: "w-full bg-primary",
            tab: "max-w-fit px-0 h-12",
            tabContent: "group-data-[selected=true]:text-primary",
          }}
        >
          <Tab
            key="category"
            title={
              <div className="flex items-center gap-2">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-4 h-4"
                >
                  <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
                  <path d="M22 12A10 10 0 0 0 12 2v10z" />
                </svg>
                <span>Category Distribution</span>
              </div>
            }
          >
            <div className="pt-6">
              <CategoryDistributionTab
                transactions={transactions}
                dateRange={effectiveDateRange}
              />
            </div>
          </Tab>
          <Tab
            key="budget"
            title={
              <div className="flex items-center gap-2">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-4 h-4"
                >
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
                <span>Budget Allocation</span>
              </div>
            }
          >
            <div className="pt-6">
              <BudgetAllocationTab
                transactions={transactions}
                dateRange={effectiveDateRange}
              />
            </div>
          </Tab>
        </Tabs>
      )}

      {/* Initial state message */}
      {!isLoaded && !isLoading && !activeFailedRange && !isReportNotFound && (
        <div className="text-center py-12 text-gray-500">
          <p>
            Select a date range and click "Get Insights" to view your financial data.
          </p>
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="text-center py-12 text-gray-500">
          <p>Loading insights...</p>
        </div>
      )}

      {/* No data state */}
      {isLoaded && transactions.length === 0 && (
        <div className="text-center py-12 text-gray-500">
          <p>
            {activeReport
              ? "This report has no transactions."
              : "No transactions found for the selected period."}
          </p>
        </div>
      )}
    </div>
  );
}
