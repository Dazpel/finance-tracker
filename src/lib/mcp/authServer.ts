// Missing configuration must throw: `jwtVerify` skips the audience check when `audience` is undefined.
function requireEnv(name: 'WORKOS_AUTHKIT_DOMAIN' | 'MCP_RESOURCE_URL') {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** This server's public URL, which is also the audience of every token it accepts. */
export const getMcpResourceUrl = () => requireEnv('MCP_RESOURCE_URL');

/**
 * The AuthKit domain as an origin, which is the `iss` claim of every token it signs.
 * The variable may hold a bare host or a full URL.
 */
export function getAuthKitIssuer() {
  const domain = requireEnv('WORKOS_AUTHKIT_DOMAIN').replace(/^https?:\/\//i, '');
  return new URL(`https://${domain}`).origin;
}
