import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, fetchMock, redirect } = vi.hoisted(() => ({
  getUser: vi.fn(),
  fetchMock: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({ getAuthorizedSessionUser: getUser }));
vi.mock('next/navigation', () => ({ redirect }));

import * as actions from './actions';
import {
  ACCOUNT_CHANGED_MESSAGE,
  COMPLETE_FAILED_MESSAGE,
  NOT_AUTHORIZED_MESSAGE,
  START_FROM_ASSISTANT_MESSAGE,
  WORKOS_TIMEOUT_MS,
  getConfirmMessage,
} from './constants';

const { completeConnect } = actions;
const AUTH_ID = 'ext_auth_123';
const EMAIL = 'a@b.c';
const REDIRECT_URI = 'https://example.authkit.app/oauth/authorize/complete?state=secret-state';

const workosReplies = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('completeConnect', () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('WORKOS_API_KEY', 'test-key');
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    getUser.mockResolvedValue({ id: 'user-1', email: EMAIL });
    // Like the real redirect(), which never returns.
    redirect.mockImplementation((url: string) => {
      throw new Error(`NEXT_REDIRECT ${url}`);
    });
    workosReplies({ redirect_uri: REDIRECT_URI });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('exposes only completeConnect as a public endpoint', () => {
    expect(Object.keys(actions)).toEqual(['completeConnect']);
  });

  it('sends the session user to WorkOS and redirects to the returned URI', async () => {
    await expect(completeConnect(AUTH_ID, EMAIL)).rejects.toThrow(`NEXT_REDIRECT ${REDIRECT_URI}`);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.workos.com/authkit/oauth2/complete');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer test-key', 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({
      external_auth_id: AUTH_ID,
      user: { id: 'user-1', email: EMAIL },
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it('makes no WorkOS call without an authorized session user', async () => {
    getUser.mockResolvedValue(null);

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: NOT_AUTHORIZED_MESSAGE });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([
    ['undefined', undefined],
    ['an empty string', ''],
    ['a non-string', { id: AUTH_ID }],
    ['an oversized string', 'x'.repeat(256)],
  ])('refuses %s as external_auth_id', async (_, input) => {
    await expect(completeConnect(input as never, EMAIL)).resolves.toEqual({ error: START_FROM_ASSISTANT_MESSAGE });
    expect(getUser).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['http', 'http://example.authkit.app/complete'],
    ['javascript', 'javascript:alert(1)'],
    ['relative', '/transactions'],
    ['missing', undefined],
  ])('refuses a %s redirect_uri', async (_, redirectUri) => {
    workosReplies({ redirect_uri: redirectUri });

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: COMPLETE_FAILED_MESSAGE });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('refuses a WorkOS error and logs only the status', async () => {
    workosReplies({ message: `bad ${AUTH_ID}` }, 422);

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: COMPLETE_FAILED_MESSAGE });
    expect(redirect).not.toHaveBeenCalled();
    expect(logged.mock.calls).toEqual([['WorkOS completion failed with status', 422]]);
  });

  it.each([
    ['another email', 'other@b.c'],
    ['a missing email', undefined],
  ])('refuses %s as the displayed account, without calling WorkOS', async (_, shownEmail) => {
    await expect(completeConnect(AUTH_ID, shownEmail as never)).resolves.toEqual({ error: ACCOUNT_CHANGED_MESSAGE });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('refuses a network failure and logs a fixed message', async () => {
    fetchMock.mockRejectedValue(new Error(`secret detail ${AUTH_ID}`));

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: COMPLETE_FAILED_MESSAGE });
    expect(redirect).not.toHaveBeenCalled();
    expect(logged.mock.calls).toEqual([['WorkOS completion request failed']]);
  });

  it.each([
    ['not JSON', '<html>'],
    ['JSON null', 'null'],
  ])('refuses a success response that is %s and logs a fixed message', async (_, body) => {
    fetchMock.mockResolvedValue(new Response(body, { status: 200 }));

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: COMPLETE_FAILED_MESSAGE });
    expect(logged.mock.calls).toEqual([['WorkOS completion returned an unreadable response']]);
  });

  it('gives up on WorkOS after the timeout', async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    // Like the real fetch: stays pending until its signal aborts.
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          controller.abort();
        })
    );

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: COMPLETE_FAILED_MESSAGE });
    expect(timeout).toHaveBeenCalledWith(WORKOS_TIMEOUT_MS);
  });

  it('refuses without any request when the API key is not set', async () => {
    vi.stubEnv('WORKOS_API_KEY', undefined);

    await expect(completeConnect(AUTH_ID, EMAIL)).resolves.toEqual({ error: COMPLETE_FAILED_MESSAGE });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged.mock.calls).toEqual([['WORKOS_API_KEY is not set']]);
  });
});

describe('getConfirmMessage', () => {
  it('names the account and warns about unrequested connections', () => {
    expect(getConfirmMessage(EMAIL)).toBe(
      'Connect an AI assistant to MoneyEye as a@b.c. It will be able to read your transactions, reports and budgets. ' +
        'Signing out of MoneyEye does not disconnect it. Only continue if you started this from your AI assistant.'
    );
  });
});
