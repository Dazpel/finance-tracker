import type { CanonicalCategory } from "@lib/categories";

export type Flow = "in" | "out";

// A user-corrected ground-truth row, normalized for map building.
export type GroundTruthRow = {
  merchantName: string | null;
  name: string;
  amount: number | null;
  category: CanonicalCategory;
  // Legacy Plaid path, carried only so few-shot examples can show it.
  plaidCategory?: string[] | null;
  // Recency tiebreaker for conflicting corrections on the same key.
  createdAt: Date;
};

export type CorrectionMap = Map<string, CanonicalCategory>;

// A category the user just set by hand on one synced row.
export type UserCorrection = {
  id: string;
  merchantName: string | null;
  name: string;
  amount: number;
  date: string;
  category: CanonicalCategory;
};

// A same-month row that may inherit a correction.
export type PropagationCandidate = {
  id: string;
  merchantName: string | null;
  name: string;
  amount: number;
  userCategoryOverride: string | null;
};
