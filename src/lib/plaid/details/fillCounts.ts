import { Prisma } from '@generated/prisma/client';
import type { FillField, TransactionDetailFields } from './types';

// Plaid may send 00:00:00 when it only knows the day.
const hasClockTime = (value: Date | string | null | undefined): boolean =>
  value != null && new Date(value).toISOString().slice(11, 19) !== '00:00:00';

const locationOf = ({ location }: TransactionDetailFields): Record<string, unknown> =>
  location && location !== Prisma.DbNull ? (location as Record<string, unknown>) : {};

const isFilled: Record<FillField, (detail: TransactionDetailFields) => boolean> = {
  logo: ({ logo_url }) => Boolean(logo_url),
  website: ({ website }) => Boolean(website),
  location: (detail) => Object.values(locationOf(detail)).some((value) => value != null),
  coordinates: (detail) => locationOf(detail).lat != null && locationOf(detail).lon != null,
  clockTime: ({ datetime, authorized_datetime }) => hasClockTime(datetime) || hasClockTime(authorized_datetime),
  paymentChannel: ({ payment_channel }) => Boolean(payment_channel),
  counterparties: ({ counterparties }) => Array.isArray(counterparties) && counterparties.length > 0,
  detailedCategory: ({ pfc_detailed }) => Boolean(pfc_detailed),
};

// How many of the rows have each field filled.
export const countFilled = (details: TransactionDetailFields[]): Record<FillField, number> => {
  const count = (field: FillField) => details.filter(isFilled[field]).length;

  return {
    logo: count('logo'),
    website: count('website'),
    location: count('location'),
    coordinates: count('coordinates'),
    clockTime: count('clockTime'),
    paymentChannel: count('paymentChannel'),
    counterparties: count('counterparties'),
    detailedCategory: count('detailedCategory'),
  };
};
