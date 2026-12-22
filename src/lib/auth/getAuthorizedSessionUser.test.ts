import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getServerSession, findUnique } = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession }));
vi.mock('@lib/prisma/prismaClient', () => ({ default: { user: { findUnique } } }));

import { getAuthorizedSessionUser } from './getAuthorizedSessionUser';

const session = { user: { name: 'Ada', email: 'ada@example.com' } };

describe('getAuthorizedSessionUser', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getServerSession.mockResolvedValue(session);
  });

  it('returns null without a database lookup when signed out', async () => {
    getServerSession.mockResolvedValue(null);

    expect(await getAuthorizedSessionUser()).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('returns null for an unknown user', async () => {
    findUnique.mockResolvedValue(null);

    expect(await getAuthorizedSessionUser()).toBeNull();
  });

  it('ignores an authorized flag on the session and trusts only the database', async () => {
    getServerSession.mockResolvedValue({ user: { ...session.user, authorized: true } });
    findUnique.mockResolvedValue({ id: 'user-1', email: 'ada@example.com', authorized: false });

    expect(await getAuthorizedSessionUser()).toBeNull();
  });

  it('returns only the id and email of a whitelisted user', async () => {
    findUnique.mockResolvedValue({ id: 'user-1', email: 'ada@example.com', authorized: true });

    expect(await getAuthorizedSessionUser()).toEqual({ id: 'user-1', email: 'ada@example.com' });
  });

  it('throws on a database failure instead of returning a verdict', async () => {
    findUnique.mockRejectedValue(new Error('db down'));

    await expect(getAuthorizedSessionUser()).rejects.toThrow('db down');
  });
});
