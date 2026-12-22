import type { CanonicalCategory } from "@lib/categories";
import type { PropagationCandidate, UserCorrection } from "./types";
import { makeCorrectionKey } from "./keys";

// Pure. For each correction, picks candidate rows with the same merchant key
// AND flow (the same notion of "merchant" as the correction lookup) whose
// current override differs. Generic/empty merchants yield nothing. When two
// corrections share a key, the later one in the list wins. Candidates must
// already be filtered to non-'user' rows in the open month by the caller.
export function selectPropagationTargets(
  corrections: UserCorrection[],
  candidates: PropagationCandidate[]
): Map<CanonicalCategory, string[]> {
  const categoryByKey = new Map<string, CanonicalCategory>();
  const correctedIds = new Set<string>();
  for (const c of corrections) {
    correctedIds.add(c.id);
    const key = makeCorrectionKey(c);
    if (key) categoryByKey.set(key, c.category);
  }

  const out = new Map<CanonicalCategory, string[]>();
  if (categoryByKey.size === 0) return out;

  for (const row of candidates) {
    if (correctedIds.has(row.id)) continue;
    const key = makeCorrectionKey(row);
    const category = key ? categoryByKey.get(key) : undefined;
    if (!category || row.userCategoryOverride === category) continue;
    const ids = out.get(category) ?? [];
    ids.push(row.id);
    out.set(category, ids);
  }
  return out;
}
