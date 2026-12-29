import { metadataCorsOptionsRequestHandler, protectedResourceHandler } from 'mcp-handler';
import { connection } from 'next/server';
// tsconfig's include skips dot folders, so Vitest cannot resolve the @lib alias from here.
import { getAuthKitIssuer, getMcpResourceUrl } from '../../../lib/mcp/authServer';

export async function GET(request: Request) {
  // Without this, Next.js would prerender the document with the build's environment variables.
  await connection();

  return protectedResourceHandler({
    authServerUrls: [getAuthKitIssuer()],
    resourceUrl: getMcpResourceUrl(),
  })(request);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
