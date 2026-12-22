import { cache } from 'react';
import { getServerSession } from 'next-auth';
import { options } from '@api/auth/[...nextauth]/options';

// Identity only (name, email), deduplicated within one server render. This does NOT
// check the whitelist: use getAuthorizedSessionUser before reading or returning data.
export const getWebSession = cache(() => getServerSession(options));
