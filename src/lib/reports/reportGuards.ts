import { ReportStatus, ReportType } from '@generated/prisma/browser';

type MergeCandidate = {
  id: string;
  status: ReportStatus;
  reportType: ReportType;
};

export type GuardFailure = { error: string; status: number };

// Pure. `owned` must already be filtered by the caller's userId, so a missing
// id means "not yours or does not exist" and maps to 404.
//
// Only approved monthly reports can merge: their rows live in Transaction.
// Draft / pending monthly reports read live SyncedTransaction rows, so moving
// Transaction rows does nothing and deleting the second report loses the
// month. Annual reports own no Transaction rows; merging would zero totals.
export const getMergeBlockReason = (
  reportId1: string,
  reportId2: string,
  owned: MergeCandidate[]
): GuardFailure | null => {
  if (reportId1 === reportId2) {
    return { error: 'Cannot merge a report with itself', status: 400 };
  }

  const first = owned.find((r) => r.id === reportId1);
  const second = owned.find((r) => r.id === reportId2);
  if (!first || !second) {
    return { error: 'Report not found', status: 404 };
  }

  const isMergeable = (r: MergeCandidate) =>
    r.reportType === ReportType.MONTHLY && r.status === ReportStatus.APPROVED;
  if (!isMergeable(first) || !isMergeable(second)) {
    return { error: 'Only approved monthly reports can be merged', status: 400 };
  }

  return null;
};

// Pure. Every requested child id must resolve to one of the caller's approved
// monthly reports (the caller filters by userId, reportType and status before
// passing `found`).
export const getAnnualBlockReason = (
  requestedIds: string[],
  foundIds: string[]
): GuardFailure | null => {
  const requested = new Set(requestedIds);
  if (requested.size === 0) {
    return { error: 'No reports selected', status: 400 };
  }

  const found = new Set(foundIds);
  for (const id of requested) {
    if (!found.has(id)) return { error: 'Report not found', status: 404 };
  }

  return null;
};
