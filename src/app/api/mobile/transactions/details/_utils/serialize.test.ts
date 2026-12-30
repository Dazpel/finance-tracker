import { describe, expect, it, vi } from 'vitest';
import type { SyncedTransaction } from '@generated/prisma/client';

vi.mock('@lib/prisma/prismaClient', () => ({ default: {} }));

import { serializeDetails } from './serialize';
import type { DetailRow } from './types';

const detail = (overrides: Partial<DetailRow> = {}): DetailRow => ({
  id: 'detail-1',
  userId: 'user-1',
  transaction_id: 'tx-1',
  merchant_name: 'Blue Bottle',
  original_description: 'SQ *BLUE BOTTLE 4411',
  authorized_date: '2026-12-26',
  authorized_datetime: new Date('2026-12-26T19:42:00.000Z'),
  datetime: null,
  logo_url: 'https://logo.example/a.png',
  website: 'bluebottle.example',
  merchant_entity_id: 'entity-1',
  merchant_category_code: '5814',
  payment_channel: 'in store',
  transaction_code: null,
  check_number: null,
  iso_currency_code: 'USD',
  unofficial_currency_code: null,
  pfc_primary: 'FOOD_AND_DRINK',
  pfc_detailed: 'FOOD_AND_DRINK_COFFEE',
  pfc_confidence_level: 'HIGH',
  pfc_version: 'v1',
  pfc_icon_url: 'https://icon.example/food.png',
  payment_reference_number: '8842119',
  payment_method: null,
  payment_processor: null,
  location: null,
  counterparties: null,
  createdAt: new Date('2026-12-27T00:00:00.000Z'),
  updatedAt: new Date('2026-12-27T00:00:00.000Z'),
  ...overrides,
});

const NULL_LOCATION = {
  address: null,
  city: null,
  region: null,
  postal_code: null,
  country: null,
  lat: null,
  lon: null,
  store_number: null,
};

describe('serializeDetails', () => {
  it('returns the typed fields in camelCase, with ISO times', () => {
    const summary = { count: 1, average: 5, monthTotal: 5, monthKey: '2026-12' };

    expect(serializeDetails(detail(), null, summary)).toEqual({
      transaction: null,
      merchantName: 'Blue Bottle',
      originalDescription: 'SQ *BLUE BOTTLE 4411',
      authorizedDate: '2026-12-26',
      authorizedDatetime: '2026-12-26T19:42:00.000Z',
      datetime: null,
      logoUrl: 'https://logo.example/a.png',
      website: 'bluebottle.example',
      paymentChannel: 'in store',
      transactionCode: null,
      checkNumber: null,
      isoCurrencyCode: 'USD',
      unofficialCurrencyCode: null,
      categoryPrimary: 'FOOD_AND_DRINK',
      categoryDetailed: 'FOOD_AND_DRINK_COFFEE',
      categoryIconUrl: 'https://icon.example/food.png',
      merchantCategoryCode: '5814',
      paymentReferenceNumber: '8842119',
      paymentMethod: null,
      paymentProcessor: null,
      location: null,
      counterparties: [],
      merchantSummary: summary,
    });
  });

  it('returns a null location when every key is null', () => {
    expect(serializeDetails(detail({ location: NULL_LOCATION }), null, null).location).toBeNull();
  });

  it('renames the location and counterparty keys', () => {
    const result = serializeDetails(
      detail({
        location: { ...NULL_LOCATION, city: 'Austin', postal_code: '78701', lat: 0, store_number: '4411' },
        counterparties: [
          {
            name: 'Square',
            type: 'payment_terminal',
            website: 'squareup.com',
            logo_url: null,
            confidence_level: 'VERY_HIGH',
            entity_id: 'entity-2',
          },
          { name: 'Someone', type: 'merchant' },
        ],
      }),
      null,
      null
    );

    expect(result.location).toEqual({
      address: null,
      city: 'Austin',
      region: null,
      postalCode: '78701',
      country: null,
      lat: 0,
      lon: null,
      storeNumber: '4411',
    });
    expect(result.counterparties).toEqual([
      {
        name: 'Square',
        type: 'payment_terminal',
        website: 'squareup.com',
        logoUrl: null,
        confidenceLevel: 'VERY_HIGH',
      },
      { name: 'Someone', type: 'merchant', website: null, logoUrl: null, confidenceLevel: null },
    ]);
  });

  it('never lets the raw object or account numbers out', () => {
    const leaky = {
      ...detail({
        counterparties: [{ name: 'Bank', type: 'merchant', account_numbers: { bacs: { account: '12345678' } } }],
      }),
      raw: { secret: 'whole-plaid-object' },
    };

    const json = JSON.stringify(serializeDetails(leaky, null, null));

    expect(json).not.toContain('raw');
    expect(json).not.toContain('whole-plaid-object');
    expect(json).not.toContain('account_numbers');
    expect(json).not.toContain('12345678');
  });

  it('includes the basics of the live row when there is one', () => {
    const liveRow = {
      id: 'row-1',
      transaction_id: 'tx-1',
      account_id: 'account-1',
      name: 'Blue Bottle',
      merchant_name: 'Blue Bottle',
      amount: 12,
      userAmountOverride: 5,
      date: '2026-12-27',
      pending: false,
      category: ['Food and Drink'],
      userCategoryOverride: null,
      notes: null,
      createdAt: new Date('2026-12-27T00:00:00.000Z'),
    } as SyncedTransaction;

    expect(serializeDetails(detail(), liveRow, null).transaction).toMatchObject({
      id: 'row-1',
      transactionId: 'tx-1',
      accountId: 'account-1',
      amount: 5,
      date: '2026-12-27',
    });
  });
});
