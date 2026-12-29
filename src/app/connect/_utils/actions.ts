'use server';

import { redirect } from 'next/navigation';
import { getAuthorizedSessionUser } from '@lib/auth/getAuthorizedSessionUser';
import { completeWorkosAuth } from './api';
import {
  ACCOUNT_CHANGED_MESSAGE,
  COMPLETE_FAILED_MESSAGE,
  MAX_EXTERNAL_AUTH_ID_LENGTH,
  NOT_AUTHORIZED_MESSAGE,
  START_FROM_ASSISTANT_MESSAGE,
} from './constants';

const isHttpsUrl = (value: string) => URL.canParse(value) && new URL(value).protocol === 'https:';

// Every export of this file is a public endpoint: the arguments are untrusted, and the
// identity sent to WorkOS comes only from the session. `displayedEmail` is what the page
// showed; it is only compared, so nobody connects an account other than the one they saw.
export async function completeConnect(externalAuthId: string, displayedEmail: string): Promise<{ error: string }> {
  if (
    typeof externalAuthId !== 'string' ||
    !externalAuthId ||
    externalAuthId.length > MAX_EXTERNAL_AUTH_ID_LENGTH
  ) {
    return { error: START_FROM_ASSISTANT_MESSAGE };
  }

  const user = await getAuthorizedSessionUser();
  if (!user) return { error: NOT_AUTHORIZED_MESSAGE };
  if (user.email !== displayedEmail) return { error: ACCOUNT_CHANGED_MESSAGE };

  // completeWorkosAuth has already logged the failure.
  const redirectUri = await completeWorkosAuth(externalAuthId, user).catch(() => null);
  if (!redirectUri || !isHttpsUrl(redirectUri)) return { error: COMPLETE_FAILED_MESSAGE };

  // redirect() works by throwing, so it must stay outside any try/catch.
  redirect(redirectUri);
}
