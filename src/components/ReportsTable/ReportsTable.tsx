import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Pagination,
  Selection,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { ReportDataDTO } from "utils/types";
import { VerticalDotsIcon } from "assets/icons/VerticalDotsIcon";
import { formatCreatedDate } from "utils/functions";
import AnnualReportCreationModal from "./AnnualReportCreationModal";
import { MAX_SELECTED_REPORTS, findReportsByIds, getNextSelectedIds } from "./selection";

type RowActions = "edit" | "delete" | "view" | "insights";

type TableRow = {
  id: string;
  name: string;
  date: string;
  revenue: number;
  expenses: number;
  total: number;
};

type ReportsTableProps = {
  reportData: ReportDataDTO[];
  reportType?: "monthly" | "anual";
  showFooter?: boolean;
  showReportButton?: boolean;
  handleOnCompare: (reportId1: string, reportId2: string) => void;
  handleOnView?: (reportId: string) => void;
  handleOnEdit?: (reportId: string) => void;
  handleOnDelete: (index: string) => Promise<void>;
  handleMerge: (reportId_1: string, reportId_2: string) => Promise<void>;
  handleAnnualReport: (reportIds: string[], reportName: string, reports: ReportDataDTO[]) => Promise<void>;
  handleOnInsights?: (reportId: string, reportType: string) => void;
  showCreateAnnualReportHeader?: boolean;
  disableHeader?: boolean;
  isDeletePending?: boolean;
  isMergePending?: boolean;
  isCreateAnnualPending?: boolean;
  selectionResetKey?: number;
};

const columns = [
  {
    key: "name",
    label: "NAME",
  },
  {
    key: "date",
    label: "DATE",
  },
  {
    key: "revenue",
    label: "REVENUE",
  },
  {
    key: "expenses",
    label: "EXPENSES",
  },
  {
    key: "total",
    label: "TOTAL",
  },
  {
    key: "actions",
    label: "ACTIONS",
  },
];

const rows = (data: ReportDataDTO[]): TableRow[] => {
  return data.map((report) => {
    return {
      id: report.id,
      name: report.reportName,
      date: formatCreatedDate(report.createdAt),
      revenue: report.revenue,
      expenses: report.expenses,
      total: report.total,
    };
  });
};

export default function ReportsTable({
  reportData,
  reportType = "monthly",
  handleOnCompare,
  handleOnDelete,
  handleOnEdit,
  handleOnView,
  handleMerge,
  handleAnnualReport,
  handleOnInsights,
  showCreateAnnualReportHeader = false,
  disableHeader = false,
  isDeletePending = false,
  isMergePending = false,
  isCreateAnnualPending = false,
  selectionResetKey = 0,
}: ReportsTableProps) {
  const isAnnual = reportType === "anual";
  const [canCompareReports, setCanCompareReports] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // Fixed when the dialog opens, so exactly the reports it names are merged.
  const [mergePair, setMergePair] = useState<ReportDataDTO[]>([]);
  const [mergeTarget, mergeSource] = mergePair;
  const [page, setPage] = useState(1);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isAnnualReportModalOpen, setIsAnnualReportModalOpen] = useState(false);
  const [reportIndexToDelete, setReportIndexToDelete] = useState<string | null>(
    null
  );

  useEffect(() => {
    setCanCompareReports(false);
    setSelectedIds([]);
    setPage(1);
  }, [selectionResetKey]);

  //pagination
  const rowsPerPage = 4;

  const pages = Math.ceil(reportData.length / rowsPerPage);

  const currentPageItems = React.useMemo(() => {
    const start = (page - 1) * rowsPerPage;
    const end = start + rowsPerPage;

    return reportData.slice(start, end);
  }, [page, reportData]);

  // Always looked up by id in the full list, so picks survive page changes.
  const selectedReports = useMemo(
    () => findReportsByIds(selectedIds, reportData),
    [selectedIds, reportData]
  );

  const handleRowSelection = (selection: Selection) => {
    const pageIds = currentPageItems.map((report) => report.id);
    setSelectedIds((previous) => getNextSelectedIds(selection, previous, pageIds));
  };

  const handleCompare = useCallback(() => {
    if (selectedReports.length === MAX_SELECTED_REPORTS) {
      handleOnCompare(selectedReports[0].id, selectedReports[1].id);
    }
  }, [selectedReports, handleOnCompare]);

  const handleMergeConfirm = async (): Promise<void> => {
    if (mergeTarget && mergeSource) {
      await handleMerge(mergeTarget.id, mergeSource.id);
      setIsMergeModalOpen(false);
    }
  };

  const displayDeleteModal = useCallback((id: string) => {
    setReportIndexToDelete(id);
    setIsDeleteModalOpen(true);
  }, []);

  const handleActions = useCallback((id: string, action: RowActions) => {
    const report = reportData.find((report) => report.id === id);
    switch (action) {
      case "edit":
        handleOnEdit?.(id);
        break;
      case "delete":
        displayDeleteModal(id);
        break;
      case "view":
        handleOnView?.(id);
        break;
      case "insights":
        if (report && handleOnInsights) {
          handleOnInsights(report.id, report.reportType);
        }
        break;
      default:
        break;
    }
  }, [handleOnEdit, handleOnView, handleOnInsights, reportData, displayDeleteModal]);

  const handleDelete = async () => {
    if (reportIndexToDelete) {
      await handleOnDelete(reportIndexToDelete);
      setIsDeleteModalOpen(false);
    }
  };

  const topContent = useMemo(() => {
    const canCompare = selectedReports.length === MAX_SELECTED_REPORTS && canCompareReports;
    return (
      <div className="flex flex-col gap-4 w-full">
        <div className="flex gap-4">
          <Button
            variant="flat"
            className="w-fit"
            onPress={() => {
              setCanCompareReports(!canCompareReports);
              setSelectedIds([]);
            }}
            isDisabled={isDeletePending || isMergePending || isCreateAnnualPending}
          >
            {!canCompareReports ? "Merge or Compare" : "Disable"}
          </Button>
          {canCompare && (
          <div className="flex space-x-2">
            <Button
              color="primary"
              variant="flat"
              className="w-fit"
              onPress={handleCompare}
              isDisabled={isMergePending}
            >
              Compare
            </Button>
            <Button
              color="primary"
              variant="flat"
              className="w-fit"
              onPress={() => {
                setMergePair(selectedReports);
                setIsMergeModalOpen(true);
              }}
              isLoading={isMergePending}
              isDisabled={isMergePending}
            >
              Merge
            </Button>
          </div>
        )}
          {showCreateAnnualReportHeader && (
            <Button
              color="primary"
              variant="flat"
              className="w-fit"
              onPress={() => setIsAnnualReportModalOpen(true)}
              isLoading={isCreateAnnualPending}
              isDisabled={isCreateAnnualPending}
            >
              Create Annual Report
            </Button>
          )}
        </div>
        {canCompareReports && selectedReports.length > 0 && (
          <p className="pl-4 text-sm text-default-500">
            Selected: {selectedReports.map((report) => report.reportName).join(", ")}
          </p>
        )}
        {canCompareReports && selectedReports.length > MAX_SELECTED_REPORTS && (
          <p className="pl-4 text-danger">
            You can only merge or compare {MAX_SELECTED_REPORTS} reports at a time.
          </p>
        )}
      </div>
    );
  }, [canCompareReports, selectedReports, showCreateAnnualReportHeader, handleCompare, isDeletePending, isMergePending, isCreateAnnualPending]);

  const bottomContent = useMemo(() => {
    return (
      <div className="flex w-full justify-center">
        <Pagination
          isCompact
          showControls
          color="default"
          page={page}
          total={pages}
          onChange={(page) => setPage(page)}
        />
      </div>
    );
  }, [ page, pages ]);

  const renderCell = useCallback(
    (report: TableRow, columnKey: React.Key) => {
      const cellValue = report[columnKey as keyof TableRow] as string;
      switch (columnKey) {
        case "actions":
          return (
            <div className="text-center">
              <Dropdown aria-label="actions dropdown">
                <DropdownTrigger>
                  <Button isIconOnly size="sm" variant="light">
                    <VerticalDotsIcon className="text-default-300" />
                  </Button>
                </DropdownTrigger>
                <DropdownMenu aria-label="dropdown options">
                  <DropdownItem key="view button" onPress={() => handleActions(report.id, "view")}>View</DropdownItem>
                  {!isAnnual ? <DropdownItem key="edit button" onPress={() => handleActions(report.id, "edit")}>Edit</DropdownItem> : null}
                  <DropdownItem key="insights button" onPress={() => handleActions(report.id, "insights")}>Insights</DropdownItem>
                  <DropdownItem key="delete button" onPress={() => handleActions(report.id, "delete")}>
                    Delete
                  </DropdownItem>
                </DropdownMenu>
              </Dropdown>
            </div>
          );
        case "revenue":
          return Math.abs(Number(cellValue)).toFixed(2);
        case "expenses":
        case "total":
          return Number(cellValue).toFixed(2);
        default:
          return cellValue;
      }
    },
    [handleActions]
  );

  return (
    <>
      <Table
        isCompact
        aria-label="Reports table"
        topContent={!disableHeader && topContent}
        bottomContent={reportData.length > rowsPerPage && bottomContent}
        topContentPlacement="inside"
        selectedKeys={selectedReports.map((report) => report.id)}
        onSelectionChange={handleRowSelection}
        selectionMode={canCompareReports ? "multiple" : "none"}
        classNames={{
          th: "last:text-center",
        }}
      >
        <TableHeader columns={columns}>
          {(column) => (
            <TableColumn key={column.key}>{column.label}</TableColumn>
          )}
        </TableHeader>
        <TableBody
          items={rows(currentPageItems)}
          emptyContent="No reports found."
        >
          {(item) => (
            <TableRow key={item.id}>
              {(columnKey) => (
                <TableCell>{renderCell(item, columnKey)}</TableCell>
              )}
            </TableRow>
          )}
        </TableBody>
      </Table>
      <Modal
        backdrop="blur"
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        isDismissable={false}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1 text-center">
                Delete Report
              </ModalHeader>
              <ModalBody>
                <p>
                  Are you sure you want to delete this report? This action
                  cannot be undone.
                </p>
              </ModalBody>
              <ModalFooter>
                <Button color="primary" onPress={onClose}>
                  Cancel
                </Button>
                <Button
                  color="danger"
                  variant="light"
                  onPress={handleDelete}
                  isLoading={isDeletePending}
                  isDisabled={isDeletePending}
                >
                  Delete
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
      <Modal
        backdrop="blur"
        isOpen={isMergeModalOpen}
        onClose={() => setIsMergeModalOpen(false)}
        isDismissable={false}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1 text-center">
                Merge Reports
              </ModalHeader>
              <ModalBody>
                <p>
                  <strong>{mergeSource?.reportName}</strong> will be merged into{" "}
                  <strong>{mergeTarget?.reportName}</strong>, the report you
                  selected first.
                </p>
                <ul className="list-disc pl-5">
                  <li>
                    <strong>{mergeTarget?.reportName}</strong> is kept. It gets
                    all transactions from both reports, without duplicates, and
                    its totals are recalculated.
                  </li>
                  <li>
                    <strong>{mergeSource?.reportName}</strong> is deleted.
                  </li>
                </ul>
                <p>This action cannot be undone.</p>
              </ModalBody>
              <ModalFooter>
                <Button color="primary" onPress={onClose}>
                  Cancel
                </Button>
                <Button
                  color="primary"
                  variant="light"
                  onPress={handleMergeConfirm}
                  isLoading={isMergePending}
                  isDisabled={isMergePending}
                >
                  Merge
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
      <AnnualReportCreationModal
        reportData={reportData}
        isOpen={isAnnualReportModalOpen}
        handleAnnualReport={handleAnnualReport}
        setIsOpen={setIsAnnualReportModalOpen}
        isCreateAnnualPending={isCreateAnnualPending}
      />
    </>
  );
}
