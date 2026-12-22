import { beforeEach, describe, expect, it, vi } from 'vitest';

const { plaidAccount, plaidClient } = vi.hoisted(() => ({
  plaidAccount: { findFirst: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  plaidClient: { linkTokenCreate: vi.fn(), itemPublicTokenExchange: vi.fn(), itemRemove: vi.fn() },
}));

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({
  getAuthorizedSessionUser: async () => ({ id: 'user-1', email: 'me@example.com' }),
}));
vi.mock('@lib/plaid', () => ({ plaidClient }));
vi.mock('@lib/plaid/syncTransactions', () => ({ syncTransactionsForAccount: vi.fn() }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: { plaidAccount } }));

import { addAccountAction, removeAccountAction } from 'app/accounts/actions';
import { POST as createLink } from './createLink/route';
import { POST as syncNow } from './syncNow/route';

const ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const request = (body: string) => new Request('http://localhost/', { method: 'POST', body });

beforeEach(() => {
  vi.resetAllMocks();
});

// `{ not: '' }` would act as a Prisma filter and match any of the user's connections.
const badIds = ['nope', { not: '' }, [ID], 5, null, undefined];

describe('connection ids from the client', () => {
  it.each(badIds)('syncNow answers 400 for %j', async (plaidAccountId) => {
    expect((await syncNow(request(JSON.stringify({ plaidAccountId })))).status).toBe(400);
    expect(plaidAccount.findFirst).not.toHaveBeenCalled();
  });

  it.each(badIds)('createLink in update mode answers 400 for %j', async (plaidAccountId) => {
    expect((await createLink(request(JSON.stringify({ updateMode: true, plaidAccountId })))).status).toBe(400);
    expect(plaidAccount.findFirst).not.toHaveBeenCalled();
    expect(plaidClient.linkTokenCreate).not.toHaveBeenCalled();
  });

  it.each(badIds)('removeAccountAction refuses %j', async (plaidAccountId) => {
    expect(await removeAccountAction(plaidAccountId as string)).toEqual({
      success: false,
      error: 'Connection not found',
    });
    expect(plaidAccount.findFirst).not.toHaveBeenCalled();
  });

  it.each([[{}, 'Bank'], ['token', { set: 'x' }], ['', 'Bank']])(
    'addAccountAction refuses non-text arguments (%j, %j)',
    async (token, name) => {
      expect((await addAccountAction(token as string, name as string)).success).toBe(false);
      expect(plaidClient.itemPublicTokenExchange).not.toHaveBeenCalled();
    }
  );

  it('answers 400 for malformed JSON', async () => {
    expect((await syncNow(request('{'))).status).toBe(400);
    expect((await createLink(request('{'))).status).toBe(400);
  });

  it('still creates a link for a new connection', async () => {
    plaidClient.linkTokenCreate.mockResolvedValue({ data: { link_token: 'link', expiration: 'later' } });

    const response = await createLink(request(JSON.stringify({ updateMode: false })));

    expect(await response.json()).toEqual({ link_token: 'link', expires_at: 'later' });
  });

  it('looks a valid id up by id and user', async () => {
    plaidAccount.findFirst.mockResolvedValue(null);

    expect((await syncNow(request(JSON.stringify({ plaidAccountId: ID })))).status).toBe(404);
    expect(plaidAccount.findFirst).toHaveBeenCalledWith({ where: { id: ID, userId: 'user-1' } });
  });
});
