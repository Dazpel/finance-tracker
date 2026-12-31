import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { webhookVerificationKeyGet } = vi.hoisted(() => ({ webhookVerificationKeyGet: vi.fn() }));

vi.mock("./client", () => ({ plaidClient: { webhookVerificationKeyGet } }));

import { verifyPlaidWebhook } from "./verifyWebhook";

const signedHeaders = (kid: string) => {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid })).toString("base64url");
  return new Headers({ "plaid-verification": `${header}.e30.c2ln` });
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
});
