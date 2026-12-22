// Kept free of server imports: client components use it too.

// Canonical form = Title Case keys exactly as `mapDefaultCategoryToCustomCategory`
// returns and as `categoryToReportKey` expects. UI lowercase values, raw Plaid
// strings, and any historical overrides all flow through `normalizeCategory`
// so totals/comparisons agree on a single representation.
const CATEGORY_CANONICAL: Record<string, string> = {
  "food & drink": "Food & Drink",
  "bills & utilities": "Bills & Utilities",
  "car": "Car",
  "entertainment": "Entertainment",
  "groceries": "Groceries",
  "health & wellness": "Health & Wellness",
  "personal": "Personal",
  "charity": "Charity",
  "shopping": "Shopping",
  "fees & adjustments": "Fees & Adjustments",
  "others": "Others",
  "revenue": "Revenue",
};

export function normalizeCategory(raw: string | null | undefined): string {
  if (!raw) return "Others";
  const key = raw.replace(/\s+and\s+/gi, " & ").trim().toLowerCase();
  return CATEGORY_CANONICAL[key] ?? "Others";
}
