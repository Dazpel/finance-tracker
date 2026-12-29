import 'server-only';
import type { AuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import { WORKOS_COMPLETE_URL, WORKOS_TIMEOUT_MS } from './constants';

// Every failure logs a fixed message and throws it: the ids, the key and the returned URL
// are sign-in secrets, and the original errors could carry them.
const fail = (message: string, ...details: number[]): never => {
  console.error(message, ...details);
  throw new Error(message);
};

// Tells WorkOS who signed in and returns the URL that hands the browser back to it.
export async function completeWorkosAuth(externalAuthId: string, user: AuthorizedSessionUser): Promise<string> {
  const apiKey = process.env.WORKOS_API_KEY;
  if (!apiKey) return fail('WORKOS_API_KEY is not set');

  const response = await fetch(WORKOS_COMPLETE_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ external_auth_id: externalAuthId, user: { id: user.id, email: user.email } }),
    signal: AbortSignal.timeout(WORKOS_TIMEOUT_MS),
  }).catch(() => fail('WorkOS completion request failed'));

  if (!response.ok) return fail('WorkOS completion failed with status', response.status);

  const body = (await response.json().catch(() => null)) as { redirect_uri: string } | null;
  if (!body) return fail('WorkOS completion returned an unreadable response');

  return body.redirect_uri;
}
