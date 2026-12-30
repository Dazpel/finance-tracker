import { describe, expect, it } from 'vitest';
import { Prisma } from '@generated/prisma/client';
import { countFilled } from './fillCounts';
import type { TransactionDetailFields } from './types';

const detail = (overrides: Partial<TransactionDetailFields> = {}): TransactionDetailFields => ({
  transaction_id: 'tx-1',
  location: Prisma.DbNull,
  counterparties: Prisma.DbNull,
  raw: {},
  ...overrides,
});

const nothing = {
  logo: 0,
  website: 0,
  location: 0,
  coordinates: 0,
  clockTime: 0,
  paymentChannel: 0,
  counterparties: 0,
  detailedCategory: 0,
};

describe('countFilled', () => {
  it('counts nothing for no rows and for empty rows', () => {
    expect(countFilled([])).toEqual(nothing);
    expect(countFilled([detail()])).toEqual(nothing);
  });

  it('counts each field over all rows', () => {
    const full = detail({
      logo_url: 'https://logo.test/m.png',
      website: 'merchant.test',
      location: { city: 'Austin', lat: 30.2, lon: -97.7 },
      datetime: new Date('2026-12-27T19:42:00Z'),
      payment_channel: 'in store',
      counterparties: [{ name: 'Square' }],
      pfc_detailed: 'FOOD_AND_DRINK_RESTAURANT',
    });

    expect(countFilled([full, detail({ website: 'other.test' }), detail()])).toEqual({
      logo: 1,
      website: 2,
      location: 1,
      coordinates: 1,
      clockTime: 1,
      paymentChannel: 1,
      counterparties: 1,
      detailedCategory: 1,
    });
  });

  it.each([
    ['midnight only', { datetime: new Date('2026-12-27T00:00:00Z') }, 0],
    ['no time', { datetime: null, authorized_datetime: null }, 0],
    ['an authorized time', { authorized_datetime: new Date('2026-12-26T00:00:01Z') }, 1],
    [
      'midnight and an authorized time',
      { datetime: new Date('2026-12-27T00:00:00Z'), authorized_datetime: new Date('2026-12-26T19:42:00Z') },
      1,
    ],
  ])('clockTime: %s', (_name, fields, expected) => {
    expect(countFilled([detail(fields)]).clockTime).toBe(expected);
  });

  it.each([
    ['a city only', { city: 'Austin', lat: null, lon: null }, 1, 0],
    ['one coordinate', { lat: 30.2, lon: null }, 1, 0],
    ['both coordinates, one of them zero', { lat: 0, lon: 6.6 }, 1, 1],
    ['every key null', { city: null, lat: null, lon: null }, 0, 0],
  ])('location: %s', (_name, location, expectedLocation, expectedCoordinates) => {
    expect(countFilled([detail({ location })])).toMatchObject({
      location: expectedLocation,
      coordinates: expectedCoordinates,
    });
  });

  it('does not count an empty counterparties list', () => {
    expect(countFilled([detail({ counterparties: [] })]).counterparties).toBe(0);
  });
});
