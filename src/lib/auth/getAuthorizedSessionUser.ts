import { cache } from 'react';
import prisma from '@lib/prisma/prismaClient';
import { getWebSession } from './getWebSession';

export type AuthorizedSessionUser = { id: string; email: string };

// Web (NextAuth cookie) counterpart of requireMobileUser: resolves the session
// email to a DB user and enforces the `authorized` whitelist. Returns null for
// no session, unknown user, or a non-whitelisted user — callers answer 401.
// A database failure throws, so it is never mistaken for a verdict.
// React cache() lasts for a single server render, so a revoked user loses access on
// the next request. Don't swap it for 'use cache'.
export const getAuthorizedSessionUser = cache(async (): Promise<AuthorizedSessionUser | null> => {
  const session = await getWebSession();
  const email = session?.user?.email;
  if (!email) return null;

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, authorized: true },
  });
  if (!user?.authorized) return null;

  return { id: user.id, email: user.email };
});
