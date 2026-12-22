import type { Selection } from '@heroui/react';

export const MAX_SELECTED_REPORTS = 2;

// Next selected report ids after a table selection change. The order is the
// order of picking, because a merge keeps the first report.
//   - 'all' (header checkbox) adds the rows of the visible page
//   - an empty set clears everything, including picks on other pages
export const getNextSelectedIds = (
  selection: Selection,
  previousIds: string[],
  pageIds: string[]
): string[] => {
  const next = selection === 'all'
    ? new Set([...previousIds, ...pageIds])
    : new Set(Array.from(selection, String));

  const kept = previousIds.filter((id) => next.has(id));
  return [...new Set([...kept, ...next])];
};

// Ids that no longer match a report (deleted or merged elsewhere) are dropped.
export const findReportsByIds = <T extends { id: string }>(ids: string[], reports: T[]): T[] =>
  ids.flatMap((id) => reports.find((report) => report.id === id) ?? []);
