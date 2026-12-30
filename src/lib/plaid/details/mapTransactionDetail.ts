import type { Location, Transaction } from 'plaid/legacy';
import { Prisma } from '@generated/prisma/client';
import type { TransactionDetailFields } from './types';

// Prisma rejects a value of the wrong type, which would fail the whole sync over an optional
// field. So what is not text, or not a readable date, becomes null; `raw` still has it.
const toText = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const toDate = (value: unknown): Date | null => {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// Plaid sends a location with every key null when it does not know one.
const isEmptyLocation = (location: Location | null | undefined): boolean =>
  !location || Object.values(location).every((value) => value == null);

const withoutAccountNumbers = (t: Transaction): Transaction => {
  const raw = structuredClone(t);
  // Not a list: we cannot tell where account numbers are in it, so it is not stored.
  if (raw.counterparties && !Array.isArray(raw.counterparties)) raw.counterparties = [];
  // Entries that are not objects are dropped: the details route could not show them.
  if (raw.counterparties) {
    raw.counterparties = raw.counterparties.filter((counterparty) => counterparty && typeof counterparty === 'object');
    raw.counterparties.forEach((counterparty) => delete counterparty.account_numbers);
  }
  return raw;
};

const toJson = (value: object) => value as Prisma.InputJsonValue;

// Fields are read defensively: Plaid can leave out ones the SDK types as required.
export const mapTransactionDetail = (t: Transaction): TransactionDetailFields => {
  const raw = withoutAccountNumbers(t);
  const pfc = t.personal_finance_category;
  const paymentMeta = t.payment_meta as Transaction['payment_meta'] | null | undefined;

  return {
    transaction_id: t.transaction_id,
    merchant_name: toText(t.merchant_name),
    original_description: toText(t.original_description),
    authorized_date: toText(t.authorized_date),
    authorized_datetime: toDate(t.authorized_datetime),
    datetime: toDate(t.datetime),
    logo_url: toText(t.logo_url),
    website: toText(t.website),
    merchant_entity_id: toText(t.merchant_entity_id),
    merchant_category_code: toText(t.merchant_category_code),
    payment_channel: toText(t.payment_channel),
    transaction_code: toText(t.transaction_code),
    check_number: toText(t.check_number),
    iso_currency_code: toText(t.iso_currency_code),
    unofficial_currency_code: toText(t.unofficial_currency_code),
    pfc_primary: toText(pfc?.primary),
    pfc_detailed: toText(pfc?.detailed),
    pfc_confidence_level: toText(pfc?.confidence_level),
    pfc_version: toText(pfc?.version),
    pfc_icon_url: toText(t.personal_finance_category_icon_url),
    payment_reference_number: toText(paymentMeta?.reference_number),
    payment_method: toText(paymentMeta?.payment_method),
    payment_processor: toText(paymentMeta?.payment_processor),
    location: isEmptyLocation(raw.location) ? Prisma.DbNull : toJson(raw.location),
    counterparties: raw.counterparties?.length ? toJson(raw.counterparties) : Prisma.DbNull,
    raw: toJson(raw),
  };
};
