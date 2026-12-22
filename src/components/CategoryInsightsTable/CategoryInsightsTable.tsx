"use client";

import React, { useState } from "react";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
  Select,
  SelectItem,
} from "@heroui/react";
import { Transaction } from "@generated/prisma/browser";
import { defaultCategories } from "../../utils/constants";
import { formatSpending, isNetRefund } from "../../utils/formatSpending";
import {
  REVENUE_CATEGORY,
  groupByReportCategory,
  type CategoryGroup,
} from "../../utils/reportAmounts";
import CategoryMonthlyChart from "./CategoryMonthlyChart";
import { DateRange } from "./types";

interface CategoryInsightsTableProps {
  transactions: Array<Transaction>;
  dateRange?: DateRange;
}

interface TopContentProps {
  activeCategories: Array<string>;
  categoryGroups: Map<string, CategoryGroup<Transaction>>;
  selectedCategory: string;
  onCategoryChange: (category: string) => void;
}

const TopContent = ({
  activeCategories,
  categoryGroups,
  selectedCategory,
  onCategoryChange,
}: TopContentProps) => {
  const currentTotal = categoryGroups.get(selectedCategory)?.amount ?? 0;
  const currentTransactions =
    categoryGroups.get(selectedCategory)?.transactions ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-between items-center mb-2">
        <div className="flex items-center gap-4">
          <Select
            label="Select Category"
            placeholder="Choose a category"
            selectedKeys={selectedCategory ? [selectedCategory] : []}
            onSelectionChange={(keys) => {
              const selected = Array.from(keys)[0] as string;
              onCategoryChange(selected);
            }}
            className="min-w-[300px]"
            classNames={{
              trigger: "min-w-[300px]",
              listbox: "min-w-[300px]",
            }}
          >
            {activeCategories.map((category) => (
              <SelectItem key={category} textValue={category}>
                <div className="flex items-center justify-between w-full min-w-0">
                  <span className="capitalize truncate">{category}</span>
                  <div className="flex items-center gap-2 text-sm text-gray-500 shrink-0">
                    <span>({categoryGroups.get(category)?.transactions.length ?? 0})</span>
                    <span className="font-medium">
                      {formatSpending(categoryGroups.get(category)?.amount ?? 0)}
                    </span>
                  </div>
                </div>
              </SelectItem>
            ))}
          </Select>
        </div>
        {selectedCategory && (
          <div className="text-right">
            <p className="text-sm text-gray-600">
              Total:{" "}
              <span
                className={`font-semibold ${isNetRefund(currentTotal) ? "text-green-600" : ""}`}
              >
                {formatSpending(currentTotal)}
              </span>
            </p>
            <p className="text-xs text-gray-500">
              {currentTransactions.length} transactions
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default function CategoryInsightsTable({
  transactions,
  dateRange,
}: CategoryInsightsTableProps) {
  const [pickedCategory, setPickedCategory] = useState<string>("");

  const categoryGroups = groupByReportCategory(transactions);

  // Filter out categories with no transactions
  const activeCategories = defaultCategories.filter((category) =>
    categoryGroups.has(category)
  );

  // Derived, not stored: the data can change under a picked category (another
  // report, or an edit), so fall back when it no longer has transactions.
  const selectedCategory = activeCategories.includes(pickedCategory)
    ? pickedCategory
    : (activeCategories[0] ?? "");

  if (activeCategories.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        <p>No transactions found for the selected date range.</p>
      </div>
    );
  }

  const currentTransactions =
    categoryGroups.get(selectedCategory)?.transactions ?? [];

  return (
    <div className="w-full flex flex-col gap-4">
      {/* Monthly Chart Section */}
      {selectedCategory && dateRange && (
        <CategoryMonthlyChart
          key={`${selectedCategory}-${dateRange.startDate}-${dateRange.endDate}`}
          transactions={transactions}
          selectedCategory={selectedCategory}
        />
      )}

      <Table
        aria-label="Category insights table"
        classNames={{
          wrapper: "min-h-[400px]",
          base: "min-h-[400px]",
          table: "min-w-full",
        }}
        topContent={
          <TopContent
            activeCategories={activeCategories}
            categoryGroups={categoryGroups}
            selectedCategory={selectedCategory}
            onCategoryChange={setPickedCategory}
          />
        }
        topContentPlacement="outside"
      >
        <TableHeader>
          <TableColumn>DATE</TableColumn>
          <TableColumn>NAME</TableColumn>
          <TableColumn className="text-right">AMOUNT</TableColumn>
        </TableHeader>
        <TableBody
          emptyContent={
            selectedCategory
              ? `No transactions found in ${selectedCategory}`
              : "Select a category to view transactions"
          }
          items={currentTransactions}
        >
          {(transaction) => (
            <TableRow key={transaction.id}>
              <TableCell>{transaction.date}</TableCell>
              <TableCell>{transaction.name}</TableCell>
              <TableCell className="text-right">
                <span
                  className={transaction.amount < 0 ? "text-green-600" : ""}
                >
                  {selectedCategory === REVENUE_CATEGORY
                    ? `$${Math.abs(transaction.amount).toFixed(2)}`
                    : formatSpending(transaction.amount)}
                </span>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
