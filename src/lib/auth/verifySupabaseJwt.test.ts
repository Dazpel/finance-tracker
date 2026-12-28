import { SignJWT, exportJWK, generateKeyPair, type JWTPayload } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { verifySupabaseJwt } from "./verifySupabaseJwt";

const PROJECT_URL = "https://project.supabase.co";
const ISSUER = `${PROJECT_URL}/auth/v1`;
const KID = "test-key";

let privateKey: CryptoKey;

const sign = (claims: JWTPayload = {}, issuer = ISSUER, audience = "authenticated") =>
  new SignJWT({ email: "ada@example.com", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: KID })
    .setSubject("sub-1")
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime("5m")
    .sign(privateKey);

const verify = (token: string) =>
  verifySupabaseJwt(new Request("http://localhost", { headers: { authorization: `Bearer ${token}` } }));

describe("verifySupabaseJwt", () => {
  beforeAll(async () => {
    const keys = await generateKeyPair("ES256");
    privateKey = keys.privateKey;
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: KID, alg: "ES256" };
    vi.stubEnv("SUPABASE_URL", PROJECT_URL);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ keys: [jwk] })));
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("accepts a normal app session", async () => {
    expect(await verify(await sign())).toEqual({ email: "ada@example.com", sub: "sub-1" });
  });

  it.each([`${PROJECT_URL}/`, `${PROJECT_URL}\n`, ` ${PROJECT_URL}`, "https://PROJECT.supabase.co"])(
    "accepts it when SUPABASE_URL is written as %j",
    async (url) => {
      vi.stubEnv("SUPABASE_URL", url);
      expect(await verify(await sign())).not.toBeNull();
      vi.stubEnv("SUPABASE_URL", PROJECT_URL);
    }
  );

  it("rejects a token issued to an OAuth client", async () => {
    expect(await verify(await sign({ client_id: "some-mcp-client" }))).toBeNull();
  });

  it("rejects a token from another issuer", async () => {
    expect(await verify(await sign({}, "https://other.supabase.co/auth/v1"))).toBeNull();
  });

  it("rejects a token for another audience", async () => {
    expect(await verify(await sign({}, ISSUER, "mcp"))).toBeNull();
  });

  it("rejects a token without an email, and a missing token", async () => {
    expect(await verify(await sign({ email: undefined }))).toBeNull();
    expect(await verifySupabaseJwt(new Request("http://localhost"))).toBeNull();
  });
});
