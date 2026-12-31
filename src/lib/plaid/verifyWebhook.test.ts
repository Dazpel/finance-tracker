import { createHash } from "crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { webhookVerificationKeyGet } = vi.hoisted(() => ({ webhookVerificationKeyGet: vi.fn() }));

vi.mock("./client", () => ({ plaidClient: { webhookVerificationKeyGet } }));

import { verifyPlaidWebhook } from "./verifyWebhook";

const signedHeaders = (kid: string) => {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid })).toString("base64url");
  return new Headers({ "plaid-verification": `${header}.e30.c2ln` });
};

const KID = "00000000-0000-0000-0000-000000000002";
const BODY = JSON.stringify({ webhook_type: "TRANSACTIONS" });
const plaidKeys = await generateKeyPair("ES256");
const otherKeys = await generateKeyPair("ES256");

const signFor = async (privateKey: CryptoKey, issuedAt: string | Date = new Date()) => {
  const token = await new SignJWT({ request_body_sha256: createHash("sha256").update(BODY).digest("hex") })
    .setProtectedHeader({ alg: "ES256", kid: KID })
    .setIssuedAt(issuedAt)
    .sign(privateKey);
  return new Headers({ "plaid-verification": token });
};

describe("verifyPlaidWebhook", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is invalid without a plaid-verification header", async () => {
    expect(await verifyPlaidWebhook("{}", new Headers())).toBe("invalid");
    expect(webhookVerificationKeyGet).not.toHaveBeenCalled();
  });

  it("is unavailable when the signing key cannot be fetched", async () => {
    webhookVerificationKeyGet.mockRejectedValue(new Error("Plaid is down"));

    const headers = signedHeaders("00000000-0000-0000-0000-000000000001");

    expect(await verifyPlaidWebhook("{}", headers)).toBe("unavailable");
  });

  describe("with Plaid's signing key", () => {
    beforeEach(async () => {
      webhookVerificationKeyGet.mockResolvedValue({ data: { key: { ...(await exportJWK(plaidKeys.publicKey)), alg: "ES256" } } });
    });

    it("is valid when Plaid signed this body", async () => {
      expect(await verifyPlaidWebhook(BODY, await signFor(plaidKeys.privateKey))).toBe("valid");
    });

    it("is invalid when another key signed the token", async () => {
      expect(await verifyPlaidWebhook(BODY, await signFor(otherKeys.privateKey))).toBe("invalid");
    });

    it("is invalid when the body was changed", async () => {
      expect(await verifyPlaidWebhook(`${BODY} `, await signFor(plaidKeys.privateKey))).toBe("invalid");
    });

    it("is invalid when the token is older than 5 minutes", async () => {
      expect(await verifyPlaidWebhook(BODY, await signFor(plaidKeys.privateKey, "6 minutes ago"))).toBe("invalid");
    });
  });
});
