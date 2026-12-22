"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Input, Button } from "@heroui/react";
import { EXPENSE_KEYS, EXPENSE_KEY_TO_DISPLAY, type ExpenseKey } from "@lib/notifications/expenseKeys";
import type { ThresholdsTableProps, ThresholdValues } from "./types";

const THRESHOLDS_QUERY_KEY = ["thresholds"];

async function fetchThresholds(): Promise<ThresholdValues> {
  const res = await fetch("/api/prisma/thresholds/get");
  const json = await res.json();
  if (!json.success) throw new Error(json.error ?? "Failed to load thresholds");
  return json.response as ThresholdValues;
}

async function saveThreshold(
  key: ExpenseKey,
  value: number
): Promise<ThresholdValues> {
  const res = await fetch("/api/prisma/thresholds/update", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [key]: value }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(typeof json.error === "string" ? json.error : "Save failed");
  return json.response as ThresholdValues;
}

export const ThresholdsTable = ({ initialThresholds }: ThresholdsTableProps) => {
  const queryClient = useQueryClient();
  const router = useRouter();
  // initialData still refetches on mount, which picks up changes made on another device.
  const { data } = useQuery({
    queryKey: THRESHOLDS_QUERY_KEY,
    queryFn: fetchThresholds,
    initialData: initialThresholds,
  });

  const handleSave = async (key: ExpenseKey, value: number) => {
    const updated = await saveThreshold(key, value);
    // Drop any refetch that started before the save, so it can't restore the old value.
    await queryClient.cancelQueries({ queryKey: THRESHOLDS_QUERY_KEY });
    // Merge only the saved key: responses to parallel saves can arrive out of order.
    queryClient.setQueryData<ThresholdValues>(THRESHOLDS_QUERY_KEY, (current) => ({
      ...(current ?? updated),
      [key]: updated[key],
    }));
    // Discards the client-cached server render, whose initialThresholds predate the save.
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-2">
      {EXPENSE_KEYS.map((key) => (
        <ThresholdRow
          key={key}
          columnKey={key}
          initialValue={data[key]}
          onSave={(value) => handleSave(key, value)}
        />
      ))}
    </div>
  );
};

function ThresholdRow({
  columnKey,
  initialValue,
  onSave,
}: {
  columnKey: ExpenseKey;
  initialValue: number;
  onSave: (value: number) => Promise<void>;
}) {
  // null means "not edited", so the input always follows the latest saved value.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const value = draft ?? String(initialValue);
  const amount = Number(value);
  const parsed = Number.isFinite(amount) && amount >= 0 ? amount : null;
  const dirty = draft !== null && parsed !== null && parsed !== initialValue;
  const placeholder = initialValue === 0 ? "No threshold" : "";

  const handleSave = async () => {
    if (!dirty || parsed === null) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave(parsed);
      // Keep anything typed while the save was in flight.
      setDraft((current) => (current === draft ? null : current));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center gap-3 p-3 rounded-lg border border-default-200">
      <div className="w-40 text-sm font-medium">{EXPENSE_KEY_TO_DISPLAY[columnKey]}</div>
      <Input
        type="number"
        value={value}
        onValueChange={(next) => setDraft(next === String(initialValue) ? null : next)}
        placeholder={placeholder}
        startContent={<span className="text-default-400">$</span>}
        min={0}
        step={1}
        size="sm"
        className="max-w-40"
        aria-label={`${EXPENSE_KEY_TO_DISPLAY[columnKey]} threshold`}
      />
      <Button
        size="sm"
        color="primary"
        isDisabled={!dirty}
        isLoading={saving}
        onPress={handleSave}
      >
        Save
      </Button>
      {errorMsg && <span className="text-danger text-xs">{errorMsg}</span>}
    </div>
  );
}
