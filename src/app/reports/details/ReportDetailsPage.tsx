"use client";

import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useDeviceSize } from "@components/hooks/useDeviceSize";
import FullScreenOverlay from "@components/Loader/Loader";
import LoadError from "@components/LoadError/LoadError";
import ReportCard from "@components/ReportCard/ReportCard";
import TransactionsTable from "@components/TransactionsTable/TransactionsTable";
import ApproveReportModal from "@components/ApproveReportModal/ApproveReportModal";
import { Button, Tab, Tabs } from "@heroui/react";
import { useNavigateWithPending } from "@hooks/useNavigateWithPending";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@hooks/useToast";
import { TOTALS_CHANGED } from "@lib/reports/constants";
import type { ReportSummary } from "@lib/reports/ownedReports/types";
import { formatCreatedDate } from "utils/functions";
import { TransactionWithNotes } from "utils/types";
import { buildSelectedCategoryKeys } from "../_utils/selectedCategoryKeys";
import { formatMonthLabel } from "./_utils/constants";
import { approveReport, fetchReportTransactions } from "./_utils/api";

const noop = () => {};

export default function ReportDetailsPage({ report }: { report: ReportSummary }) {
  const router = useRouter();
  const isMobile = useDeviceSize();
  const { navigate, isPending: isNavigating } = useNavigateWithPending();
  const queryClient = useQueryClient();
  const { successToast, errorToast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);
  const [displayTransactions, setDisplayTransactions] = useState(false);
  const [transactions, setTransactions] = useState([] as TransactionWithNotes[]);
  const [selectedKeys, setSelectedKeys] = useState(new Set<string>());
  const [isApproving, setIsApproving] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [approveNotice, setApproveNotice] = useState("");
  const [isRefreshing, startRefresh] = useTransition();
  const pendingFetch = useRef<AbortController | null>(null);
  const { reportName, createdAt, id, reportType, status, month, year, totals } = report;
  const monthLabel = formatMonthLabel(month, year, reportName);
  const canApprove = status === "PENDING_APPROVAL" && reportType === "MONTHLY";

  const dropTransactions = () => {
    pendingFetch.current?.abort();
    setIsLoading(false);
    setIsError(false);
    setDisplayTransactions(false);
    setTransactions([]);
  };

  // Next keeps this page mounted (hidden) after navigation, so drop the loaded
  // transactions on hide; they may have been edited by the time the user returns.
  // The report itself is server data and is refreshed after a save (router.refresh).
  useLayoutEffect(() => {
    return () => {
      dropTransactions();
      setIsConfirmOpen(false);
    };
  }, []);

  const openConfirm = () => {
    setApproveNotice("");
    setIsConfirmOpen(true);
  };
  const closeConfirm = () => setIsConfirmOpen(false);

  // The list page may still be mounted (hidden) with the old data.
  const refetchReportsList = () =>
    queryClient.invalidateQueries({ queryKey: ["reportsData"], refetchType: "all" });

  const returnToReports = async () => {
    await refetchReportsList();
    closeConfirm();
    setIsApproving(false);
    navigate("/reports");
    // Drops the server-rendered pages kept for Back, which show the old status.
    router.refresh();
  };

  const handleApprove = async () => {
    setIsApproving(true);
    setApproveNotice("");
    const result = await approveReport(id, totals);
    if (!result.ok && result.code === TOTALS_CHANGED) {
      // Keep the dialog open: the refresh brings the new totals into it, and
      // Approve stays disabled until they are there.
      setApproveNotice(result.error);
      dropTransactions();
      refetchReportsList();
      startRefresh(() => router.refresh());
      setIsApproving(false);
      return;
    }
    if (!result.ok) {
      errorToast(result.error);
      setIsApproving(false);
      // Any other 409 cannot be retried here (e.g., another tab approved it
      // first). Drop back to /reports so the list refetches the current state.
      if (result.status === 409) {
        await returnToReports();
      }
      return;
    }
    successToast(`Report approved (${result.transactionsAdded} transactions locked)`);
    await returnToReports();
  };

  const fetchTransactions = async () => {
    const controller = new AbortController();
    pendingFetch.current = controller;
    setIsLoading(true);
    setIsError(false);
    try {
      const loaded = await fetchReportTransactions(id, reportType, controller.signal);
      if (controller.signal.aborted) return;
      setTransactions(loaded);
      setSelectedKeys(buildSelectedCategoryKeys(loaded));
      setDisplayTransactions(true);
    } catch {
      if (controller.signal.aborted) return;
      setIsError(true);
    }
    setIsLoading(false);
  };

  const renderTransactionsTable = () =>
    displayTransactions && (
      <TransactionsTable
        tableMode="view"
        generateSelectedCategoryKeys={noop}
        goBack={noop}
        goForward={noop}
        selectedKeys={selectedKeys}
        transactions={transactions}
        updateHistory={noop}
        descriptionToUse="name"
        onEdit={noop}
      />
    );

  const renderReportCard = () => <ReportCard reportData={totals} />;

  const renderTabs = () =>
    isMobile && displayTransactions ? (
      <Tabs aria-label="Options">
        <Tab key="transactions" title="Transactions">
          {renderTransactionsTable()}
        </Tab>
        <Tab key="report" title="Report">
          {renderReportCard()}
        </Tab>
      </Tabs>
    ) : (
      <div className="flex gap-4">
        {renderTransactionsTable()}
        {renderReportCard()}
      </div>
    );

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
        <div className="flex gap-2 mb-5">
          <Button
            className="w-fit"
            color="primary"
            isLoading={isLoading}
            isDisabled={isLoading || displayTransactions}
            onPress={() => fetchTransactions()}
          >
            View Transactions
          </Button>
          {reportType !== "ANNUAL" && (
            <Button
              className="w-fit"
              color="primary"
              variant="bordered"
              onPress={() => navigate(`/reports/edit?reportId=${id}`)}
            >
              Edit
            </Button>
          )}
          {canApprove && (
            <Button
              className="w-fit"
              color="success"
              isLoading={isApproving}
              onPress={openConfirm}
            >
              Approve & Lock
            </Button>
          )}
        </div>
        {isError && (
          <LoadError message="Could not load the transactions." onRetry={fetchTransactions} />
        )}
        <div className="flex flex-col gap-4">{renderTabs()}</div>
      </div>
      <ApproveReportModal
        isOpen={isConfirmOpen}
        onClose={closeConfirm}
        onConfirm={handleApprove}
        monthLabel={monthLabel}
        isSubmitting={isApproving || isRefreshing}
        totals={totals}
        notice={approveNotice}
      />
      {isNavigating && <FullScreenOverlay />}
    </div>
  );
}
