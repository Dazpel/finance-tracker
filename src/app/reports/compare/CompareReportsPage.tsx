"use client";

import React, { useState } from "react";
import ReportCard from "@components/ReportCard/ReportCard";
import { Button, Tooltip } from "@heroui/react";
import SwapIcon from "assets/icons/SwapIcon";
import type { ReportSummary } from "@lib/reports/ownedReports/types";
import { compareTotals } from "./_utils/compareTotals";

type CompareReportsPageProps = {
  report1: ReportSummary;
  report2: ReportSummary;
};

const styledBreakdown = (breakdown: string, index: number) => {
  const isIncreased = breakdown.includes("increased");
  const isRevenueOrTotal =
    breakdown.includes("Revenue") || breakdown.includes("Total");

  // Simplified color logic
  let textColor;
  if (isRevenueOrTotal) {
    textColor = isIncreased ? "text-green-500" : "text-red-500";
  } else {
    textColor = isIncreased ? "text-red-500" : "text-green-500";
  }

  // Splitting the text for styling
  const splitText = isIncreased
    ? breakdown.split("increased")
    : breakdown.split("decreased");

  return (
    <p key={index}>
      {splitText[0]}
      <span className={textColor}>
        {isIncreased ? "increased" : "decreased"}
      </span>
      {splitText[1]}
    </p>
  );
};

export default function CompareReportsPage({ report1, report2 }: CompareReportsPageProps) {
  const [isSwapped, setIsSwapped] = useState(false);
  const [first, second] = isSwapped ? [report2, report1] : [report1, report2];

  const ReportAnalysis = () =>
    compareTotals(first.totals, second.totals).map((result, index) =>
      styledBreakdown(result, index)
    );

  return (
    <div className="flex flex-col">
      <h3 className="text-xl font-semibold mb-4">Comparing reports</h3>
      <div className="flex gap-4 items-center">
        <div className="flex flex-col gap-2 items-center">
          <label>Report 1: {first.reportName}</label>
          <ReportCard reportData={first.totals} />
        </div>
        <Tooltip content="Swap Order">
          <Button
            isIconOnly
            color="primary"
            aria-label="swap"
            onPress={() => setIsSwapped((swapped) => !swapped)}
          >
            <SwapIcon />
          </Button>
        </Tooltip>
        <div className="flex flex-col gap-2 items-center">
          <label>Report 2: {second.reportName}</label>
          <ReportCard reportData={second.totals} />
        </div>
      </div>
      <div className="flex flex-col gap-4 mt-8">
        <h3 className="text-xl font-semibold mb-4">
          Report Comparison Analysis:
        </h3>
        <div className="flex flex-col gap-2">{ReportAnalysis()}</div>
      </div>
    </div>
  );
}
