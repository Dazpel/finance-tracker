import type { PairVerdict } from "@lib/plaid/duplicates/types";

export const columns = [
  {
    key: "institutionName",
    label: "INSTITUTION",
  },
  {
    key: "status",
    label: "STATUS",
  },
  {
    key: "lastSuccessfulUpdate",
    label: "LAST SUCCESSFUL UPDATE",
  },
  {
    key: "lastFailedUpdate",
    label: "LAST FAILED UPDATE",
  },
  {
    key: "lastWebhook",
    label: "LAST WEBHOOK",
  },
  {
    key: "lastLocalSyncAt",
    label: "LAST LOCAL SYNC",
  },
  {
    key: "actions",
    label: "ACTIONS",
  },
];

export const verdictInfo: Record<PairVerdict, { label: string; color: "danger" | "warning" | "default" }> = {
  both: { label: "Both copies", color: "danger" },
  onlyOriginal: { label: "Only the first copy", color: "warning" },
  onlyLateCopy: { label: "Only the late copy", color: "warning" },
  neither: { label: "Neither copy", color: "default" },
};
