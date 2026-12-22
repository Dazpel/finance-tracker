import React, { useMemo } from "react";
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { useWindowHeight } from "@components/hooks/useWindowHeight";
import { formatReportValue, isNetRefundValue } from "./formatReportValue";

type TableRow = {
  key: number;
  category: string;
  amount: string;
  isNetRefund: boolean;
};

export type ReportData = {
  [key: string]: number;
};

type ReportCardProps = {
  actionButtonText?: "Create Report" | "Update Report";
  reportData: ReportData;
  showFooter?: boolean;
  showReportButton?: boolean;
  handleSubmitReport?: () => Promise<void>;
  handleOnViewDetails?: () => void;
  fixedPosition?: boolean;
};

const columns = [
  {
    key: "category",
    label: "CATEGORY",
  },
  {
    key: "amount",
    label: "AMOUNT",
    with: "30px",
  },
];

const rows = (data: ReportData): TableRow[] =>
  Object.entries(data).map(([key, value], index) => ({
    key: index,
    category: key,
    amount: formatReportValue(key, value),
    isNetRefund: isNetRefundValue(key, value),
  }));

export default function ReportCard({
  actionButtonText = "Create Report",
  reportData,
  handleSubmitReport,
  handleOnViewDetails,
  showReportButton = false,
  showFooter = false,
  fixedPosition = false,
}: ReportCardProps) {
  const deviceHeight = useWindowHeight();
  const cardPosition = useMemo(() => {
    const position = fixedPosition ? "fixed" : "relative"

    return deviceHeight !== undefined && deviceHeight < 600 ? "relative" : position;
  }, [deviceHeight, fixedPosition]);

  const renderCell = React.useCallback(
    (item: TableRow, columnKey: React.Key) => {
      const boldedArray = ["expenses", "total", "revenue"];
      switch (columnKey) {
        case "category":
          const isBolded = boldedArray.includes(item.category);
          return isBolded ? (
            <span className="font-bold capitalize">{item.category}</span>
          ) : (
            <span className="capitalize">{item.category}</span>
          );

        default:
          return item.isNetRefund ? (
            <span className="text-green-600">{item.amount}</span>
          ) : (
            item.amount
          );
      }
    },
    []
  );
  const classNames = useMemo(
    () => ({
      td: [
        "group-data-[last=true]:bg-default-100 group-data-[last=true]:font-bold",
      ],
    }),
    []
  );
  const bottomContent = React.useMemo(() => {
    if (!showFooter) return null;
    return (
      <div className="w-full">
        <Button
          color="primary"
          className="w-full"
          onPress={handleOnViewDetails}
        >
          View Details
        </Button>
      </div>
    );
  }, [showFooter, handleOnViewDetails]);
  return (
    <div className="flex flex-col w-80 relative">
      <div className={`flex flex-col gap-4 ${cardPosition} bottom-[10px]`}>
        <Table
          isCompact
          aria-label="Report card table"
          classNames={classNames}
          bottomContent={bottomContent}
          bottomContentPlacement="inside"
        >
          <TableHeader columns={columns}>
            {(column) => (
              <TableColumn key={column.key}>{column.label}</TableColumn>
            )}
          </TableHeader>
          <TableBody
            items={rows(reportData)}
            emptyContent="No transactions found yet."
          >
            {(item) => (
              <TableRow key={item.key}>
                {(columnKey) => (
                  <TableCell>{renderCell(item, columnKey)}</TableCell>
                )}
              </TableRow>
            )}
          </TableBody>
        </Table>
        {showReportButton && (
          <Button color="primary" onPress={handleSubmitReport}>
            {actionButtonText}
          </Button>
        )}
      </div>
    </div>
  );
}
