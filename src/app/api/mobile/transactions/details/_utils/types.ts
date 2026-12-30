import type { PlaidTransactionDetail } from '@generated/prisma/client';
import type { SerializedFeedTransaction } from '@api/mobile/transactions/synced/_utils/feed';

// A detail row as this route reads it: `raw` never leaves the database.
export type DetailRow = Omit<PlaidTransactionDetail, 'raw'>;

export type DetailLocation = {
  address: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  lat: number | null;
  lon: number | null;
  storeNumber: string | null;
};

export type DetailCounterparty = {
  name: string;
  type: string;
  website: string | null;
  logoUrl: string | null;
  confidenceLevel: string | null;
};

export type MerchantSummary = {
  count: number;
  average: number;
  monthTotal: number;
  monthKey: string; // YYYY-MM
};

export type TransactionDetailsResponse = {
  transaction: SerializedFeedTransaction | null; // null when no live row exists
  merchantName: string | null;
  originalDescription: string | null;
  authorizedDate: string | null; // YYYY-MM-DD
  authorizedDatetime: string | null; // ISO
  datetime: string | null; // ISO
  logoUrl: string | null;
  website: string | null;
  paymentChannel: string | null;
  transactionCode: string | null;
  checkNumber: string | null;
  isoCurrencyCode: string | null;
  unofficialCurrencyCode: string | null;
  categoryPrimary: string | null;
  categoryDetailed: string | null;
  categoryIconUrl: string | null;
  merchantCategoryCode: string | null;
  paymentReferenceNumber: string | null;
  paymentMethod: string | null;
  paymentProcessor: string | null;
  location: DetailLocation | null;
  counterparties: DetailCounterparty[];
  merchantSummary: MerchantSummary | null;
};
