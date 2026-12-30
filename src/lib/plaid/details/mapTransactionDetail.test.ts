import { describe, it, expect } from 'vitest';
import type { Transaction } from 'plaid/legacy';
import { Prisma } from '@generated/prisma/client';
import { mapTransactionDetail } from './mapTransactionDetail';

// Plaid can leave out fields the SDK types as required, so the fixture starts from the
// bare minimum and each test adds what it needs.
const transaction = (overrides: Record<string, unknown> = {}): Transaction =>
  ({
    transaction_id: 'tx-1',
    account_id: 'acc-1',
    amount: 42.1,
    date: '2026-12-27',
    name: 'SQ *MERCHANT',
    ...overrides,
  }) as unknown as Transaction;

const emptyLocation = {
  address: null,
  city: null,
  region: null,
  postal_code: null,
  country: null,
  lat: null,
  lon: null,
  store_number: null,
};

describe('mapTransactionDetail', () => {
  it('maps the scalar fields', () => {
    const detail = mapTransactionDetail(
      transaction({
        merchant_name: 'Merchant',
        original_description: 'SQ *MERCHANT 4411 AUSTIN TX',
        authorized_date: '2026-12-26',
        authorized_datetime: '2026-12-26T19:42:00Z',
        datetime: '2026-12-27T08:00:00Z',
        logo_url: 'https://logo.test/m.png',
        website: 'merchant.test',
        merchant_entity_id: 'entity-1',
        merchant_category_code: '5812',
        payment_channel: 'in store',
        transaction_code: 'purchase',
        check_number: '101',
        iso_currency_code: 'USD',
        unofficial_currency_code: 'XYZ',
        personal_finance_category: {
          primary: 'FOOD_AND_DRINK',
          detailed: 'FOOD_AND_DRINK_RESTAURANT',
          confidence_level: 'HIGH',
          version: 'v1',
        },
        personal_finance_category_icon_url: 'https://icon.test/food.png',
        payment_meta: {
          reference_number: '8842119',
          payment_method: 'ACH',
          payment_processor: null,
          payee: 'x',
        },
      })
    );

    expect(detail).toMatchObject({
      transaction_id: 'tx-1',
      merchant_name: 'Merchant',
      original_description: 'SQ *MERCHANT 4411 AUSTIN TX',
      authorized_date: '2026-12-26',
      authorized_datetime: new Date('2026-12-26T19:42:00Z'),
      datetime: new Date('2026-12-27T08:00:00Z'),
      logo_url: 'https://logo.test/m.png',
      website: 'merchant.test',
      merchant_entity_id: 'entity-1',
      merchant_category_code: '5812',
      payment_channel: 'in store',
      transaction_code: 'purchase',
      check_number: '101',
      iso_currency_code: 'USD',
      unofficial_currency_code: 'XYZ',
      pfc_primary: 'FOOD_AND_DRINK',
      pfc_detailed: 'FOOD_AND_DRINK_RESTAURANT',
      pfc_confidence_level: 'HIGH',
      pfc_version: 'v1',
      pfc_icon_url: 'https://icon.test/food.png',
      payment_reference_number: '8842119',
      payment_method: 'ACH',
      payment_processor: null,
    });
  });

  it('stores an all-null location as null', () => {
    const detail = mapTransactionDetail(transaction({ location: emptyLocation }));

    expect(detail.location).toBe(Prisma.DbNull);
  });

  it('keeps a location with any value as given', () => {
    const location = { ...emptyLocation, city: 'Austin' };

    expect(mapTransactionDetail(transaction({ location })).location).toEqual(location);
  });

  it('strips account numbers from counterparties and raw', () => {
    const input = transaction({
      counterparties: [
        { name: 'Square', type: 'payment_terminal', account_numbers: { bacs: { account: '1' } } },
        { name: 'Merchant', type: 'merchant' },
        { name: 'Bank', type: 'financial_institution', account_numbers: { bacs: { account: '2' } } },
      ],
    });
    const before = structuredClone(input);

    const detail = mapTransactionDetail(input);

    const stripped = [
      { name: 'Square', type: 'payment_terminal' },
      { name: 'Merchant', type: 'merchant' },
      { name: 'Bank', type: 'financial_institution' },
    ];
    expect(detail.counterparties).toStrictEqual(stripped);
    expect(detail.raw).toHaveProperty('counterparties', stripped);
    expect(JSON.stringify(detail)).not.toContain('account_numbers');
    expect(input).toStrictEqual(before);
  });

  it('stores an empty counterparties list as null', () => {
    expect(mapTransactionDetail(transaction({ counterparties: [] })).counterparties).toBe(Prisma.DbNull);
  });

  it('keeps unknown fields in raw', () => {
    expect(mapTransactionDetail(transaction({ some_future_field: 1 })).raw).toHaveProperty(
      'some_future_field',
      1
    );
  });

  it('stores an unreadable datetime as null', () => {
    expect(mapTransactionDetail(transaction({ datetime: 'not a date' })).datetime).toBeNull();
  });

  it('stores optional fields of the wrong type as null, and keeps them in raw', () => {
    const wrong = {
      merchant_name: { name: 'Merchant' },
      merchant_category_code: 5812,
      authorized_date: 20261226,
      datetime: 1798358400000,
      check_number: 101,
      personal_finance_category: { primary: ['FOOD_AND_DRINK'], detailed: 1 },
      payment_meta: { reference_number: 8842119 },
    };

    const detail = mapTransactionDetail(transaction(wrong));

    expect(detail).toMatchObject({
      merchant_name: null,
      merchant_category_code: null,
      authorized_date: null,
      datetime: null,
      check_number: null,
      pfc_primary: null,
      pfc_detailed: null,
      payment_reference_number: null,
    });
    expect(detail.raw).toMatchObject(wrong);
  });

  it('drops counterparty entries that are not objects', () => {
    const detail = mapTransactionDetail(transaction({ counterparties: [null, 'x', { name: 'Square' }] }));

    expect(detail.counterparties).toStrictEqual([{ name: 'Square' }]);
    expect(detail.raw).toHaveProperty('counterparties', [{ name: 'Square' }]);
  });

  it('stores nothing of counterparties that are not a list', () => {
    const detail = mapTransactionDetail(transaction({ counterparties: { account_numbers: { bacs: '1' } } }));

    expect(detail.counterparties).toBe(Prisma.DbNull);
    expect(JSON.stringify(detail)).not.toContain('account_numbers');
  });

  it('missing optional fields become null', () => {
    const input = transaction();
    const { transaction_id, raw, location, counterparties, ...scalars } = mapTransactionDetail(input);

    expect(transaction_id).toBe('tx-1');
    expect(raw).toStrictEqual(input);
    expect(location).toBe(Prisma.DbNull);
    expect(counterparties).toBe(Prisma.DbNull);
    expect(Object.keys(scalars)).toHaveLength(22);
    expect(Object.values(scalars).every((value) => value === null)).toBe(true);
  });
});
