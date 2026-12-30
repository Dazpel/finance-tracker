import type { FillField } from "@lib/plaid/details/types";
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

// Below this share of matched transactions the stored ids are in doubt, so filling is not offered.
export const MIN_MATCH_RATE = 0.9;

export const fillFieldLabels: Record<FillField, string> = {
  logo: "Logo",
  website: "Website",
  location: "Location",
  coordinates: "Coordinates",
  clockTime: "Time of day",
  paymentChannel: "Payment channel",
  counterparties: "Counterparties",
  detailedCategory: "Detailed category",
};
