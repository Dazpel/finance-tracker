import React, { useCallback,  useState } from "react";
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
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { RecurringReportDataDTO } from "utils/types";
import { VerticalDotsIcon } from "assets/icons/VerticalDotsIcon";

type RowActions = "delete" | "view";

type TableRow = {
  id: string;
  name: string;
  inflow: number;
  outflow: number;
  total: number;
};

type RecurringReportsTableProps = {
  reportData: RecurringReportDataDTO[];
  handleOnView?: (reportId: string) => void;
  handleOnDelete: (reportId: string) => Promise<void>;
};

const columns = [
  {
    key: "name",
    label: "NAME",
  },
  {
    key: "inflow",
    label: "INFLOW",
  },
  {
    key: "outflow",
    label: "OUTFLOW",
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

const rows = (data: RecurringReportDataDTO[]): TableRow[] => {
  return data.map((report) => {
    return {
      id: report.id,
      name: report.reportName,
      inflow: report.inflow,
      outflow: report.outflow,
      // Not report.total: older reports were saved without its minus sign.
      total: Number((report.inflow - report.outflow).toFixed(2)),
    };
  });
};

export default function RecurringReportsTable({
  reportData,
  handleOnDelete,
  handleOnView,
}: RecurringReportsTableProps) {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [reportIdToDelete, setReportIdToDelete] = useState<string | null>(
    null
  );
    
  const displayDeleteModal = useCallback((id: string) => {
    setReportIdToDelete(id);
    setIsDeleteModalOpen(true);
  }, []);

  const handleActions = useCallback(
    (id: string, action: RowActions) => {
      switch (action) {
        case "delete":
          displayDeleteModal(id);
          break;
        case "view":
          handleOnView?.(id);
          break;
        default:
          break;
      }
    },
    [handleOnView, displayDeleteModal]
  );

  const handleDelete = async () => {
    if (reportIdToDelete) {
      await handleOnDelete(reportIdToDelete);
      setIsDeleteModalOpen(false);
    }
  };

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
                  <DropdownItem
                    key="view button"
                    onPress={() => handleActions(report.id, "view")}
                  >
                    View
                  </DropdownItem>
                  <DropdownItem
                    key="delete button"
                    onPress={() => handleActions(report.id, "delete")}
                  >
                    Delete
                  </DropdownItem>
                </DropdownMenu>
              </Dropdown>
            </div>
          );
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
        topContentPlacement="inside"
        classNames={{
          th: "last:text-center",
        }}
      >
        <TableHeader columns={columns}>
          {(column) => (
            <TableColumn key={column.key}>{column.label}</TableColumn>
          )}
        </TableHeader>
        <TableBody items={rows(reportData)} emptyContent="No reports found.">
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
                <Button color="danger" variant="light" onPress={handleDelete}>
                  Delete
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
