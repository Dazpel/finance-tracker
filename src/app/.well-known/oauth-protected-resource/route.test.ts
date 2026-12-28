import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { connection } = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }));

// connection() only works inside a Next.js request.
vi.mock('next/server', () => ({ connection }));

import { GET, OPTIONS } from './route';

const RESOURCE_URL = 'https://app.example.com/api/mcp';
const get = () => GET(new Request('https://internal.example/.well-known/oauth-protected-resource'));

describe('/.well-known/oauth-protected-resource', () => {
  beforeEach(() => {
    vi.stubEnv('MCP_RESOURCE_URL', RESOURCE_URL);
    vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', 'example.authkit.app');
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each(['example.authkit.app', 'https://example.authkit.app/', ' EXAMPLE.authkit.app\n'])(
    'names the MCP URL and the AuthKit issuer when the domain is written as %j',
    async (domain) => {
      vi.stubEnv('WORKOS_AUTHKIT_DOMAIN', domain);

      expect(await (await get()).json()).toEqual({
        resource: RESOURCE_URL,
        authorization_servers: ['https://example.authkit.app'],
      });
      expect(connection).toHaveBeenCalled();
    }
  );

  it.each(['MCP_RESOURCE_URL', 'WORKOS_AUTHKIT_DOMAIN'])('throws when %s is not set', async (name) => {
    vi.stubEnv(name, undefined);
    await expect(get()).rejects.toThrow(name);
  });

  it('answers browser preflight requests', () => {
    expect(OPTIONS().headers.get('access-control-allow-origin')).toBe('*');
  });
});
