"use client";

import React, { useLayoutEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import EditTransactionModal from "@components/EditTransactionModal/EditTransactionModal";
import { useDeviceSize } from "@components/hooks/useDeviceSize";
import FullScreenOverlay from "@components/Loader/Loader";
import ReportCard from "@components/ReportCard/ReportCard";
import ReportChangedModal from "@components/ReportChangedModal/ReportChangedModal";
import TransactionsTable from "@components/TransactionsTable/TransactionsTable";
import { Input, Tab, Tabs } from "@heroui/react";
import useUndoRedoState from "hooks/useUndoRedoState";
import { useNavigateWithPending } from "@hooks/useNavigateWithPending";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@hooks/useToast";
import { defaultCategories } from "utils/constants";
import { buildReportCardData } from "utils/reportCardData";
import type { ReportSummary } from "@lib/reports/ownedReports/types";
import { buildSelectedCategoryKeys } from "../_utils/selectedCategoryKeys";
import { updateReport, type LoadedReport } from "./_utils/api";
import { convertToCSV, formatCreatedDate } from "utils/functions";
import { CategoryValues, TransactionWithNotes } from "utils/types";

type EditReportPageProps = {
  report: ReportSummary;
  initialTransactions: TransactionWithNotes[];
};

const handleDownload = (transactions: TransactionWithNotes[]) => {
  const csvData = transactions.map(({ amount, category, date, name }) => ({
    amount,
    category,
    date,
    name,
  }));

  const csv = convertToCSV(csvData);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', 'transactions.csv');
  link.click();
};

export default function EditReportPage({ report, initialTransactions }: EditReportPageProps) {
  const router = useRouter();
  const isMobile = useDeviceSize();
  const { navigate, isPending: isNavigating } = useNavigateWithPending();
  const queryClient = useQueryClient();
  const { errorToast } = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editableTransaction, setEditableTransaction] = useState({} as TransactionWithNotes);
  const [selectedCategory, setSelectedCategory] = useState(new Set<string>());
  const [isLoading, setIsLoading] = useState(false);
  const [isChangedOpen, setIsChangedOpen] = useState(false);
  const [isReloading, startReload] = useTransition();
  const { reportName: currentReportName, createdAt, id, status } = report;
  const isPendingReport = status === "DRAFT" || status === "PENDING_APPROVAL";

  const [reportName, setReportName] = useState(currentReportName);
  const [isReportNameValid, setIsReportNameValid] = useState(true);

  const { history, setHistory, index, lastIndex, goBack, goForward } =
    useUndoRedoState({
      transactions: initialTransactions,
      selectedKeys: buildSelectedCategoryKeys(initialTransactions),
    });
  // What this page started from, sent with every save (see LoadedReport).
  const [loaded] = useState<LoadedReport>(() => ({
    status,
    updatedAt: report.updatedAt,
    rows: initialTransactions.map(({ transaction_id, category, amount, notes }) => ({
      transaction_id,
      category,
      amount,
      notes,
    })),
  }));

  // Next keeps this page mounted (hidden) after navigation, and a hidden page does
  // not hide a modal rendered through a portal.
  useLayoutEffect(() => () => setIsChangedOpen(false), []);

  const { transactions, selectedKeys } = history;
  const canUndo = index > 0;
  const canRedo = index < lastIndex;

  const handleReportNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsReportNameValid(true);
    const reportNameRegex = /^[a-zA-Z0-9\s]+$/;
    const reportName = e.target.value;
    if (reportName.length > 0 && reportNameRegex.test(reportName)) {
      setIsReportNameValid(true);
    } else {
      setIsReportNameValid(false);
    }
    setReportName(reportName);
  };

  const updateHistory = (
    transactions: TransactionWithNotes[],
    selectedKeys: Set<string>
  ) => {
    const newState = {
      transactions,
      selectedKeys,
    };

    setHistory(newState);
  };

  const generateSelectedCategoryKeys = (transactions: TransactionWithNotes[]) =>
    updateHistory(transactions, buildSelectedCategoryKeys(transactions));

  const isAllCategoriesAccepted = useMemo(() => {
    let result = true;
    Object.entries(selectedKeys).forEach(([_, iterator]) => {
      const val = iterator.values();
      const category: keyof CategoryValues = val.next().value;
      if (!defaultCategories.includes(category)) {
        result = false;
      }
    });
    return result;
  }, [selectedKeys]);

  const generatedReportData = useMemo(
    () => buildReportCardData(selectedKeys, transactions),
    [selectedKeys, transactions]
  );

  const handleUpdateReport = async () => {
    if (!isAllCategoriesAccepted) {
      errorToast("Please make sure all categories are recognized");
      return;
    }

    if (!isReportNameValid || reportName.length === 0) {
      errorToast("Please enter a report name");
      return;
    }

    setIsLoading(true);

    try {
      const result = await updateReport({ transactions, reportId: id, reportName, loaded });
      if (result === "changed") {
        setIsChangedOpen(true);
        setIsLoading(false);
        return;
      }
      if (result === "failed") {
        errorToast("Error submitting report");
        setIsLoading(false);
        return;
      }
      // Refetch first: the list page may still be mounted (hidden) with the old data.
      await queryClient.invalidateQueries({ queryKey: ["reportsData"], refetchType: "all" });
      setIsLoading(false);
      navigate("/reports");
      // Drops the server-rendered pages kept for Back (details, this editor),
      // which still hold the report as it was before the save.
      router.refresh();
    } catch (error) {
      errorToast("Error submitting report");
      setIsLoading(false);
    }
  };

  // The server renders this page with a new key on every load, so fresh data
  // replaces the whole editor, its undo history included.
  const handleReload = () => {
    queryClient.invalidateQueries({ queryKey: ["reportsData"], refetchType: "all" });
    startReload(() => router.refresh());
  };

  const handleEdit = (transactionId: string) => {
    setEditableTransaction(transactions.find((t) => t.transaction_id === transactionId) as TransactionWithNotes);
    setSelectedCategory(new Set<string>());
    setIsModalOpen(true);
  }

  const getCategorySelected = useMemo(() => {
    const rawCategory = editableTransaction?.category?.[0] ?? "others";
    const defaultCategory = rawCategory.replace("and", "&").toLocaleLowerCase();
    const categorySelected = selectedCategory.values().next().value;
    const val = categorySelected || defaultCategory;

    return val;
  }, [selectedCategory, editableTransaction]);

  const handleEditSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formValues = e.target as HTMLFormElement;
    const prevTransactions = [...transactions];
    const newCategory = new Set().add(getCategorySelected);
    const transactionId = editableTransaction.transaction_id;
    const newKeys = { ...selectedKeys, [transactionId]: newCategory };

    const transactionIndex = prevTransactions.findIndex(
      (transaction) => transaction.transaction_id === transactionId
    );

    const updatedTransaction = {
      ...editableTransaction,
      name: (formValues[0] as HTMLInputElement)?.value,
      amount: -Number((formValues[1] as HTMLInputElement)?.value),
      notes: (formValues[2] as HTMLTextAreaElement)?.value || undefined,
      category: [formValues[3]?.ariaLabel || "others"],
    };

    prevTransactions[transactionIndex] = updatedTransaction;
    updateHistory(prevTransactions, newKeys);
    setIsModalOpen(false);
  }

  const renderTransactionsTable = () => (
    <TransactionsTable
      canRedo={canRedo}
      canUndo={canUndo}
      generateSelectedCategoryKeys={generateSelectedCategoryKeys}
      goBack={goBack}
      goForward={goForward}
      selectedKeys={selectedKeys}
      transactions={transactions}
      updateHistory={updateHistory}
      onEdit={handleEdit}
      descriptionToUse="name"
      isPendingReport={isPendingReport}
    />
  );

  const renderReportCard = () => (
    <ReportCard
      actionButtonText="Update Report"
      showReportButton={transactions.length > 0}
      reportData={generatedReportData}
      handleSubmitReport={handleUpdateReport}
      fixedPosition={!isMobile}
    />
  );

  const renderTabs = () =>
    isMobile ? (
      <Tabs aria-label="Options" className="mt-4">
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
      <h3 className="text-xl font-semibold mb-4">Editing Report</h3>
      <div className="flex flex-col gap-2">
        <p className="font-bold">
          Report Name: <span className="font-normal">{reportName}</span>
        </p>
        <p className="font-bold">
          Created:{" "}
          <span className="font-normal">{formatCreatedDate(createdAt)}</span>
        </p>
        {/* <button onPress={() => handleDownload(transactions)}>Download CSV</button> */}
        {transactions.length === 0 && <p>This report has no transactions.</p>}
        {transactions.length > 0 && (
          <div className="flex flex-col gap-4">
            <Input
              type="text"
              label="Report name"
              placeholder="Enter a report name"
              className="w-fit"
              variant="faded"
              value={reportName}
              isInvalid={!isReportNameValid}
              errorMessage={!isReportNameValid && "Please enter a report name"}
              onChange={handleReportNameChange}
            />
            {renderTabs()}
          </div>
        )}
      </div>
      {(isLoading || isNavigating) && <FullScreenOverlay />}
      <ReportChangedModal
        isOpen={isChangedOpen}
        onClose={() => setIsChangedOpen(false)}
        onReload={handleReload}
        isReloading={isReloading}
      />
      <EditTransactionModal 
        isModalOpen={isModalOpen}
        setIsModalOpen={setIsModalOpen}
        editableTransaction={editableTransaction}
        getCategorySelected={getCategorySelected}
        selectedCategory={selectedCategory}
        handleEditSubmit={handleEditSubmit}
        setSelectedCategory={setSelectedCategory}
        descriptionToUse="name"
        isPendingReport={isPendingReport}
      />
    </div>
  );
}
