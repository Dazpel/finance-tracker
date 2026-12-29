import { SignJWT, exportJWK, generateKeyPair, type JWTPayload } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));

vi.mock('@lib/prisma/prismaClient', () => ({ default: { user: { findUnique } } }));

import { verifyMcpToken } from './requireMcpUser';

const AUTHKIT_DOMAIN = 'example.authkit.app';
const ISSUER = `https://${AUTHKIT_DOMAIN}`;
const RESOURCE_URL = 'https://app.example.com/api/mcp';
const KID = 'test-key';
const USER_ID = 'user-1';

let privateKey: CryptoKey;
const fetchJwks = vi.fn();

const sign = (claims: JWTPayload = {}, key = privateKey) =>
  new SignJWT({
    iss: ISSUER,
    aud: RESOURCE_URL,
    sub: USER_ID,
    exp: Math.floor(Date.now() / 1000) + 300,
    client_id: 'client-1',
    scope: 'openid mcp:read',
    ...claims,
  })
    .setProtectedHeader({ alg: 'ES256', kid: KID })
    .sign(key);

const verify = (token?: string) => verifyMcpToken(new Request(RESOURCE_URL), token);

describe('verifyMcpToken', () => {
  beforeAll(async () => {
    const keys = await generateKeyPair('ES256');
    privateKey = keys.privateKey;
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: KID, alg: 'ES256' };
    fetchJwks.mockImplementation(async () => Response.json({ keys: [jwk] }));
    vi.stubGlobal('fetch', fetchJwks);
  });

  beforeEach(() => {
    vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', AUTHKIT_DOMAIN);
    vi.stubEnv('MCP_RESOURCE_URL', RESOURCE_URL);
    findUnique.mockReset();
    findUnique.mockImplementation(async ({ where }) =>
      where.id === USER_ID ? { id: USER_ID, authorized: true } : null
    );
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('resolves a good token to the app user', async () => {
    const token = await sign();

    expect(await verify(token)).toEqual({
      token,
      clientId: 'client-1',
      scopes: ['openid', 'mcp:read'],
      extra: { userId: USER_ID },
    });
    expect(String(fetchJwks.mock.calls[0][0])).toBe(`${ISSUER}/oauth2/jwks`);
  });

  it.each([ISSUER, `${ISSUER}/`, `${AUTHKIT_DOMAIN}\n`, ` ${ISSUER}`, 'EXAMPLE.authkit.app'])(
    'accepts it when WORKOS_AUTHKIT_DOMAIN is written as %j',
    async (domain) => {
      vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', domain);
      expect(await verify(await sign())).toBeDefined();
    }
  );

  it.each<[string, JWTPayload]>([
    ['from another issuer', { iss: 'https://other.authkit.app' }],
    ['for another audience', { aud: 'https://app.example.com/other' }],
    ['that has expired', { exp: Math.floor(Date.now() / 1000) - 60 }],
    ['without an expiry', { exp: undefined }],
    ['without a subject', { sub: undefined }],
    ['without a client_id', { client_id: undefined }],
    ['without the mcp:read scope', { scope: 'openid mcp:readwrite' }],
    ['without any scope', { scope: undefined }],
    [
      'issued by Supabase to the mobile app',
      { iss: 'https://project.supabase.co/auth/v1', aud: 'authenticated', client_id: undefined, scope: undefined },
    ],
  ])('rejects a token %s before reading the user', async (_, claims) => {
    expect(await verify(await sign(claims))).toBeUndefined();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects a token signed with another key', async () => {
    const { privateKey: otherKey } = await generateKeyPair('ES256');
    expect(await verify(await sign({}, otherKey))).toBeUndefined();
  });

  it('rejects a missing or malformed token', async () => {
    expect(await verify()).toBeUndefined();
    expect(await verify('not-a-jwt')).toBeUndefined();
  });

  it('rejects an unknown user', async () => {
    expect(await verify(await sign({ sub: 'user-2' }))).toBeUndefined();
  });

  it('rejects a user who is not authorized', async () => {
    findUnique.mockResolvedValue({ id: USER_ID, authorized: false });
    expect(await verify(await sign())).toBeUndefined();
  });

  it.each<[string, () => Promise<Response>]>([
    ['cannot be reached', async () => Promise.reject(new TypeError('fetch failed'))],
    ['times out', async () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['answers with an error status', async () => new Response(null, { status: 503 })],
    ['answers with something other than JSON', async () => new Response('<html>')],
    ['answers with JSON that is not a key set', async () => Response.json({ error: 'down' })],
  ])('throws when the key set endpoint %s', async (_, answer) => {
    // A fresh module has no cached keys, so it has to fetch them.
    vi.resetModules();
    const fresh = await import('./requireMcpUser');
    fetchJwks.mockImplementationOnce(answer);

    await expect(fresh.verifyMcpToken(new Request(RESOURCE_URL), await sign())).rejects.toThrow();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects a token signed with a key id that is not in the key set', async () => {
    const token = await new SignJWT({ client_id: 'client-1' })
      .setProtectedHeader({ alg: 'ES256', kid: 'unknown-key' })
      .sign(privateKey);
    expect(await verify(token)).toBeUndefined();
  });

  it('throws when the user lookup fails', async () => {
    findUnique.mockRejectedValue(new Error('database down'));
    await expect(verify(await sign())).rejects.toThrow('database down');
  });

  it.each(['WORKOS_AUTHKIT_DOMAIN', 'MCP_RESOURCE_URL'])('throws when %s is not set', async (name) => {
    vi.stubEnv(name, undefined);
    await expect(verify(await sign())).rejects.toThrow(name);
  });
});
