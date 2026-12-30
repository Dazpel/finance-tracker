import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, plaidAccount, refillDetailsForAccount } = vi.hoisted(() => ({
  getUser: vi.fn(),
  plaidAccount: { findFirst: vi.fn() },
  refillDetailsForAccount: vi.fn(),
}));

vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({ getAuthorizedSessionUser: getUser }));
vi.mock('@lib/plaid/details/refill', () => ({ refillDetailsForAccount }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: { plaidAccount } }));

import { POST } from './route';

const ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const account = { id: ID, userId: 'user-1', accessToken: 'secret' };
const post = (body: unknown) =>
  POST(new Request('http://localhost/', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ id: 'user-1' });
  plaidAccount.findFirst.mockResolvedValue(account);
  refillDetailsForAccount.mockResolvedValue({ written: 0 });
});

describe('POST refillDetails', () => {
  it('refuses signed-out callers', async () => {
    getUser.mockResolvedValue(null);

    expect((await post({ plaidAccountId: ID, dryRun: true })).status).toBe(401);
    expect(plaidAccount.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed JSON', '{'],
    ['a bad id', { plaidAccountId: 'nope', dryRun: true }],
    ['a filter as id', { plaidAccountId: { not: '' }, dryRun: true }],
    ['a missing dryRun', { plaidAccountId: ID }],
    ['a text dryRun', { plaidAccountId: ID, dryRun: 'false' }],
  ])('answers 400 for %s', async (_name, body) => {
    expect((await post(body)).status).toBe(400);
    expect(plaidAccount.findFirst).not.toHaveBeenCalled();
    expect(refillDetailsForAccount).not.toHaveBeenCalled();
  });

  it("answers 404 for another user's connection", async () => {
    plaidAccount.findFirst.mockResolvedValue(null);

    expect((await post({ plaidAccountId: ID, dryRun: false })).status).toBe(404);
    expect(plaidAccount.findFirst.mock.calls[0][0].where).toEqual({ id: ID, userId: 'user-1' });
    expect(refillDetailsForAccount).not.toHaveBeenCalled();
  });

  it.each([true, false])('passes dryRun %s through', async (dryRun) => {
    const response = await post({ plaidAccountId: ID, dryRun });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, result: { written: 0 } });
    expect(refillDetailsForAccount).toHaveBeenCalledExactlyOnceWith(account, { dryRun });
  });

  it.each([
    [{ response: { data: { error_code: 'ITEM_LOGIN_REQUIRED' } } }, 'ITEM_LOGIN_REQUIRED'],
    [new Error('database detail'), 'Refill failed'],
  ])('answers 500 with a safe message', async (error, message) => {
    refillDetailsForAccount.mockRejectedValue(error);

    const response = await post({ plaidAccountId: ID, dryRun: true });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: message });
  });
});
