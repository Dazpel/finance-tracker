import type { Location, TransactionCounterparty } from 'plaid/legacy';
import type { SyncedTransaction } from '@generated/prisma/client';
import { serializeFeedTransaction } from '@api/mobile/transactions/synced/_utils/feed';
import type {
  DetailCounterparty,
  DetailLocation,
  DetailRow,
  MerchantSummary,
  TransactionDetailsResponse,
} from './types';

// Both JSON columns hold Plaid's own objects, written by mapTransactionDetail.
const serializeLocation = (json: DetailRow['location']): DetailLocation | null => {
  const stored = json as Partial<Location> | null;
  if (!stored) return null;

  const location = {
    address: stored.address ?? null,
    city: stored.city ?? null,
    region: stored.region ?? null,
    postalCode: stored.postal_code ?? null,
    country: stored.country ?? null,
    lat: stored.lat ?? null,
    lon: stored.lon ?? null,
    storeNumber: stored.store_number ?? null,
  };
  return Object.values(location).some((value) => value !== null) ? location : null;
};

const serializeCounterparties = (json: DetailRow['counterparties']): DetailCounterparty[] => {
  const stored = (json ?? []) as unknown as TransactionCounterparty[];
  return stored.map((counterparty) => ({
    name: counterparty.name,
    type: counterparty.type,
    website: counterparty.website ?? null,
    logoUrl: counterparty.logo_url ?? null,
    confidenceLevel: counterparty.confidence_level ?? null,
  }));
};

// Fields are listed one by one so that a new column is never returned by accident.
export const serializeDetails = (
  detail: DetailRow,
  liveRow: SyncedTransaction | null,
  merchantSummary: MerchantSummary | null
): TransactionDetailsResponse => ({
  transaction: liveRow ? serializeFeedTransaction(liveRow) : null,
  merchantName: detail.merchant_name,
  originalDescription: detail.original_description,
  authorizedDate: detail.authorized_date,
  authorizedDatetime: detail.authorized_datetime?.toISOString() ?? null,
  datetime: detail.datetime?.toISOString() ?? null,
  logoUrl: detail.logo_url,
  website: detail.website,
  paymentChannel: detail.payment_channel,
  transactionCode: detail.transaction_code,
  checkNumber: detail.check_number,
  isoCurrencyCode: detail.iso_currency_code,
  unofficialCurrencyCode: detail.unofficial_currency_code,
  categoryPrimary: detail.pfc_primary,
  categoryDetailed: detail.pfc_detailed,
  categoryIconUrl: detail.pfc_icon_url,
  merchantCategoryCode: detail.merchant_category_code,
  paymentReferenceNumber: detail.payment_reference_number,
  paymentMethod: detail.payment_method,
  paymentProcessor: detail.payment_processor,
  location: serializeLocation(detail.location),
  counterparties: serializeCounterparties(detail.counterparties),
  merchantSummary,
});
