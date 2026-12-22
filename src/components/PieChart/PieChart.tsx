"use client";

import React from "react";
import {
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Card, CardBody, CardHeader } from "@heroui/react";
import { Transaction } from "@generated/prisma/browser";
import { formatSpending, isNetRefund } from "../../utils/formatSpending";
import { calculateFiftyThirtyTwenty } from "../../utils/insights";
import { REVENUE_CATEGORY } from "../../utils/reportAmounts";
import { getPieData } from "./getPieData";
import type { CategoryData } from "./types";

interface PieChartProps {
  transactions: Array<Transaction>;
}

const getLegendLabel = ({ category, amount, percentage }: CategoryData): string => {
  if (percentage !== null) return `${percentage.toFixed(1)}%`;
  if (category === REVENUE_CATEGORY) return "Income";
  return isNetRefund(amount) ? "Net refund" : "0.0%";
};

export default function PieChart({ transactions }: PieChartProps) {
  const { legend, slices } = getPieData(transactions);
  const { revenue, expenses } = calculateFiftyThirtyTwenty(transactions);

  const chartData = slices.map((d) => ({
    name: d.category,
    value: d.amount,
    color: d.color,
  }));

  if (legend.length === 0) {
    return (
      <Card className="w-full">
        <CardHeader>
          <h3 className="text-lg font-semibold">Category Distribution</h3>
        </CardHeader>
        <CardBody>
          <div className="text-center py-8 text-gray-500">
            <p>No transaction data available for the selected date range.</p>
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader className="flex flex-col gap-2 justify-start items-start">
        <h3 className="text-lg font-semibold">Category Distribution</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <p className="text-xs uppercase text-gray-500">Revenue</p>
            <p className="text-xl font-semibold">${revenue.toFixed(2)}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-gray-500">Expenses</p>
            <p
              className={`text-xl font-semibold ${isNetRefund(expenses) ? "text-green-600" : ""}`}
            >
              {formatSpending(expenses)}
            </p>
          </div>
        </div>
      </CardHeader>
      <CardBody>
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Pie Chart */}
          <div className="flex justify-center lg:w-1/2">
            <div className="h-[300px] w-full max-w-sm">
              {slices.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center text-sm text-gray-500">
                  <p>No net spending to chart for this period.</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <RechartsPieChart>
                    <Pie
                      data={chartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={100}
                      innerRadius={40}
                      labelLine={false}
                      label={false}
                    >
                      {chartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: unknown, name: unknown): [string, string] => {
                        const nameStr = String(name ?? "");
                        const slice = slices.find(
                          (data) => data.category === nameStr
                        );
                        const percent = (slice?.percentage ?? 0).toFixed(1);
                        return [
                          `$${Number(value ?? 0).toFixed(2)} (${percent}%)`,
                          nameStr,
                        ];
                      }}
                      contentStyle={{
                        backgroundColor: 'white',
                        border: '1px solid #e5e7eb',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
                      }}
                    />
                  </RechartsPieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Legend */}
          <div className="lg:w-1/2">
            <div className="space-y-3">
              {legend.map((data) => (
                <div
                  key={data.category}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-4 h-4 rounded-full ${
                        data.percentage === null ? "border border-default-300" : ""
                      }`}
                      style={
                        data.percentage === null ? undefined : { backgroundColor: data.color }
                      }
                    />
                    <span className="text-sm font-medium capitalize">
                      {data.category}
                    </span>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold">
                      {getLegendLabel(data)}
                    </div>
                    <div
                      className={`text-xs ${
                        isNetRefund(data.amount) ? "text-green-600" : "text-gray-500"
                      }`}
                    >
                      {formatSpending(data.amount)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
