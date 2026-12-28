import type { AuthInfo } from '@modelcontextprotocol/server';
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';
import { getAuthKitIssuer, getMcpResourceUrl } from '@lib/mcp/authServer';
import { MCP_READ_SCOPE } from '@lib/mcp/constants';
import prisma from '@lib/prisma/prismaClient';

let JWKS: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJWKS(issuer: string) {
  if (!JWKS) {
    JWKS = createRemoteJWKSet(new URL(`${issuer}/oauth2/jwks`));
  }
  return JWKS;
}

// jose uses these codes when the key set cannot be fetched or read. The generic one covers
// a non-200 answer and a body that is not JSON.
const KEY_SET_ERROR_CODES = [errors.JOSEError.code, errors.JWKSTimeout.code, errors.JWKSInvalid.code];

// Network failures are not JOSE errors at all.
const isTokenError = (error: unknown) =>
  error instanceof errors.JOSEError && !KEY_SET_ERROR_CODES.includes(error.code);

async function verifyClaims(token: string): Promise<JWTPayload | null> {
  const issuer = getAuthKitIssuer();
  const audience = getMcpResourceUrl();

  try {
    const { payload } = await jwtVerify(token, getJWKS(issuer), {
      issuer,
      audience,
      requiredClaims: ['sub', 'exp'],
    });
    return payload;
  } catch (error) {
    if (!isTokenError(error)) throw error;
    return null;
  }
}

/** Resolves an MCP bearer token to an app user. Database, key set and configuration errors throw. */
export async function verifyMcpToken(_req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  if (!bearerToken) return undefined;

  const claims = await verifyClaims(bearerToken);
  if (!claims || typeof claims.client_id !== 'string') return undefined;

  const scopes = typeof claims.scope === 'string' ? claims.scope.split(' ') : [];
  if (!scopes.includes(MCP_READ_SCOPE)) return undefined;

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: { id: true, authorized: true },
  });
  if (!user?.authorized) return undefined;

  return { token: bearerToken, clientId: claims.client_id, scopes, extra: { userId: user.id } };
}
