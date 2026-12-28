import { jwtVerify, createRemoteJWKSet } from "jose";

let JWKS: ReturnType<typeof createRemoteJWKSet> | null = null;

// Supabase Auth's base URL, which is also the `iss` claim of every token it signs.
// Parsing it ignores stray whitespace, a trailing slash and uppercase in the variable, any
// of which would otherwise fail the exact `iss` comparison and lock out every mobile user.
const getIssuer = () => `${new URL(process.env.SUPABASE_URL ?? "").origin}/auth/v1`;

function getJWKS() {
  if (!JWKS) {
    JWKS = createRemoteJWKSet(new URL(`${getIssuer()}/.well-known/jwks.json`));
  }
  return JWKS;
}

export async function verifySupabaseJwt(
  req: Request
): Promise<{ email: string; sub: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getJWKS(), {
      audience: "authenticated",
      issuer: getIssuer(),
    });
    // Supabase's OAuth server gives third-party clients (e.g. MCP) tokens with this same
    // audience, plus a `client_id`. Only the app's own sessions may use the mobile API.
    if (payload.client_id !== undefined) return null;
    if (typeof payload.email !== "string") return null;
    return { email: payload.email, sub: payload.sub as string };
  } catch {
    return null;
  }
}
