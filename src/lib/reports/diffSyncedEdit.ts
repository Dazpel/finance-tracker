import type { SyncedTransaction } from "@generated/prisma/client";
import { normalizeCategory } from "./normalizeCategory";

export type SyncedEditPatch = {
  // Set only when the user changed the category shown to them.
  category?: { userCategoryOverride: string; categorySource: "user" };
  // Set only when the user changed the amount shown to them. null = revert to
  // Plaid's amount.
  amount?: { userAmountOverride: number | null };
  // Set only when the user changed the notes. null = cleared.
  notes?: { notes: string | null };
};

export type EditableValues = {
  category?: string[] | null;
  amount?: number | null;
  notes?: string | null;
};

// Pure. Decides what a web report edit changes on one SyncedTransaction, by
// comparing what the user submitted with what the edit page had LOADED, never
// with the live row: a value changed meanwhile by a sync, the AI or the mobile
// app would look like a user edit. An untouched field yields no key.
export function diffSyncedEdit(
  existing: Pick<SyncedTransaction, "amount">,
  loaded: EditableValues,
  edited: EditableValues
): SyncedEditPatch {
  const patch: SyncedEditPatch = {};

  const editedLabel = edited.category?.[0];
  if (editedLabel) {
    const desiredCategory = normalizeCategory(editedLabel);
    if (desiredCategory !== normalizeCategory(loaded.category?.[0])) {
      patch.category = { userCategoryOverride: desiredCategory, categorySource: "user" };
    }
  }

  const editedAmount = edited.amount;
  if (typeof editedAmount === "number" && Number.isFinite(editedAmount) && editedAmount !== loaded.amount) {
    patch.amount = {
      userAmountOverride: editedAmount === existing.amount ? null : editedAmount,
    };
  }

  // The editor sends no notes at all for an empty field.
  const editedNotes = edited.notes || null;
  if (editedNotes !== (loaded.notes || null)) {
    patch.notes = { notes: editedNotes };
  }

  return patch;
}
