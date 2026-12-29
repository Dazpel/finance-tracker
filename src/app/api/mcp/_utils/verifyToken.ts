import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { verifyMcpToken } from '@lib/auth/requireMcpUser';
import { describeError } from '@lib/mcp/describeError';

/**
 * `withMcpAuth` reports any unknown error as an invalid token, which asks the user to sign in again.
 * A server error makes it answer 500 instead, so an outage does not look like a bad token.
 */
export async function verifyToken(request: Request, bearerToken?: string) {
  try {
    return await verifyMcpToken(request, bearerToken);
  } catch (error) {
    console.error(JSON.stringify({ event: 'mcp_auth_error', ...describeError(error) }));
    throw new OAuthError(OAuthErrorCode.ServerError, 'Could not verify the token');
  }
}
