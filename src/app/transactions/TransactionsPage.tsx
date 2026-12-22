"use client";

import React, { useMemo, useState } from "react";
import DateRangePicker, {
  DateRange,
} from "@components/DateRangePicker/DateRangePicker";
import { sortTransactionsByDateDesc } from "utils/functions";
import { defaultCategories } from "utils/constants";
import { buildReportCardData } from "utils/reportCardData";
import ReportCard from "@components/ReportCard/ReportCard";
import { CategoryValues, TransactionWithNotes } from "utils/types";
import PlaidButton from "@components/PlaidButton/PlaidButton";
import useUndoRedoState from "hooks/useUndoRedoState";
import TransactionsTable from "@components/TransactionsTable/TransactionsTable";
import { Input, Tab, Tabs } from "@heroui/react";
import LoadError from "@components/LoadError/LoadError";
import FullScreenOverlay from "@components/Loader/Loader";
import EditTransactionModal from "@components/EditTransactionModal/EditTransactionModal";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import PageLoader from "@components/PageLoader/PageLoader";
import usePreventNavigation from "@components/hooks/usePreventNavigation";
import { useDeviceSize } from "@components/hooks/useDeviceSize";
import { useNavigateWithPending } from "@hooks/useNavigateWithPending";
import { createReport, fetchHasConnectedAccounts, fetchPlaidTransactions } from "./_utils/api";

export default function TransactionsPage() {
  const { navigate, isPending: isNavigating } = useNavigateWithPending();
  const queryClient = useQueryClient();
  const isMobile = useDeviceSize();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editableTransaction, setEditableTransaction] = useState({} as TransactionWithNotes);
  const [selectedCategory, setSelectedCategory] = useState(new Set<string>());
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [reportName, setReportName] = useState("");
  const [isReportNameValid, setIsReportNameValid] = useState(true);
  
  const [failedDateRange, setFailedDateRange] = useState<DateRange | null>(null);

  const {
    isPending,
    data: hasConnectedAccounts,
    isError: isAccountCheckError,
    isFetching: isCheckingAccounts,
    refetch: recheckAccounts,
  } = useQuery({
    queryKey: ['accessTokenValid'],
    queryFn: fetchHasConnectedAccounts,
  });
  // A cached "no accounts" is not trusted once a later check failed (e.g. right after
  // connecting one); a cached "has accounts" stays usable.
  const isAccountCheckFailed = isAccountCheckError && !hasConnectedAccounts;
  
  const { history, setHistory, index, lastIndex, goBack, goForward } =
    useUndoRedoState({ transactions: [], selectedKeys: new Set([]) });

  const { transactions, selectedKeys } = history;
  const canUndo = index > 1;
  const canRedo = index < lastIndex;

  usePreventNavigation(canUndo);

  const handleReportNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsReportNameValid(true);
    const reportNameRegex = /^[a-zA-Z0-9\s-]+$/;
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

  const generateSelectedCategoryKeys = (transactions: TransactionWithNotes[]) => {
    let newKeys = transactions.reduce(
      (acc: any, transaction: TransactionWithNotes) => {
        if (transaction.category) {
          acc[transaction.transaction_id] = new Set([
            transaction.category[0].replace("and", "&").toLocaleLowerCase(),
          ]);
        } else {
          acc[transaction.transaction_id] = new Set(["others"]);
        }
        return acc;
      },
      {}
    );

    updateHistory(transactions, newKeys);
  };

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

  const getTransactionData = async (dateRange: DateRange) => {
    setIsError(false);
    setErrorMessage("");
    setFailedDateRange(null);

    try {
      setIsLoading(true);
      const sortedTransactions = sortTransactionsByDateDesc(
        await fetchPlaidTransactions(dateRange)
      );
      generateSelectedCategoryKeys(sortedTransactions);
      setIsLoading(false);
    } catch(e) {
      console.error({e});
      setFailedDateRange(dateRange);
      setIsLoading(false);
    }
  };
  const generatedReportData = useMemo(
    () => buildReportCardData(selectedKeys, transactions),
    [selectedKeys, transactions]
  );

  const handleSubmitReport = async () => {
    setIsError(false);
    setErrorMessage("");

    if (!isAllCategoriesAccepted) {
      setErrorMessage("Please make sure all categories are recognized");
      setIsError(true);
      return;
    }

    if (!isReportNameValid || reportName.length === 0) {
      setErrorMessage("Please enter a report name");
      setIsError(true);
      return;
    }

    try {
      setIsLoading(true);
      const success = await createReport(transactions, reportName);
      if (!success) {
        setIsLoading(false);
        setErrorMessage("Error submitting report");
        return setIsError(true);
      }
      // Refetch first: the list page may still be mounted (hidden) with the old data.
      await queryClient.invalidateQueries({ queryKey: ["reportsData"], refetchType: "all" });
      setIsLoading(false);
      navigate("/reports");
    } catch (error) {
      setIsLoading(false);
      setIsError(true);
      setErrorMessage("Error submitting report");
    }
  };

// This needs to be refactored into a hook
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
    const newCategory = new Set().add(getCategorySelected.toLowerCase());
    const transactionId = editableTransaction.transaction_id;
    const newKeys = { ...selectedKeys, [transactionId]: newCategory };
    const transactionIndex = prevTransactions.findIndex(
      (transaction) => transaction.transaction_id === transactionId
    );

    const updatedTransaction = {
      ...editableTransaction,
      original_description: (formValues[0] as HTMLInputElement)?.value,
      amount: -Number((formValues[1] as HTMLInputElement)?.value),
      notes: (formValues[2] as HTMLTextAreaElement)?.value || undefined,
      category: [formValues[3]?.ariaLabel || "others"],
    };
    
    prevTransactions[transactionIndex] = updatedTransaction;
    updateHistory(prevTransactions, newKeys);
    setIsModalOpen(false);
  }
////////////////////////////////////////

  if (isPending) {
    return <PageLoader />;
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
    />
  );

  const renderReportCard = () => (
    <ReportCard
      showReportButton={transactions.length > 0}
      reportData={generatedReportData}
      handleSubmitReport={handleSubmitReport}
      fixedPosition={!isMobile}
    />
  );

  const renderTabs = () =>
    isMobile ? (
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
    <div className="h-inherit">
      {isError && <p className="mb-4 text-danger">{errorMessage}</p>}
      {failedDateRange && (
        <div className="mb-4">
          <LoadError
            message="We couldn't fetch your transactions. Check your bank connections and try again."
            onRetry={() => getTransactionData(failedDateRange)}
            isRetrying={isLoading}
          />
        </div>
      )}
      {isAccountCheckFailed && (
        <div className="mb-4">
          <LoadError
            message="We couldn't check your connected accounts."
            onRetry={() => recheckAccounts()}
            isRetrying={isCheckingAccounts}
          />
        </div>
      )}
      {hasConnectedAccounts && (
        <DateRangePicker
          label="Select date range to fetch transactions"
          labelPlacement="outside"
          onSubmit={getTransactionData}
          buttonText="Fetch Transactions"
          className="w-fit mb-4"
          isLoading={isLoading}
        />
      )}
      {!hasConnectedAccounts && !isAccountCheckFailed && (
        <div>
          <p className="mb-4">
            You need to connect an account to fetch transactions
          </p>
          <PlaidButton />
        </div>
      )}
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
      {(isLoading || isNavigating) && <FullScreenOverlay />}
      <EditTransactionModal
        isModalOpen={isModalOpen}
        setIsModalOpen={setIsModalOpen}
        editableTransaction={editableTransaction}
        getCategorySelected={getCategorySelected}
        selectedCategory={selectedCategory}
        handleEditSubmit={handleEditSubmit}
        setSelectedCategory={setSelectedCategory}
      />
    </div>
  );
}
