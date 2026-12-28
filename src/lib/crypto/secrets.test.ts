import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret } from "./decryptSecret";
import { encryptSecret, isEncrypted } from "./encryptSecret";

const TOKEN = "access-production-1234";
const newKey = () => randomBytes(32).toString("base64");

describe("secret encryption", () => {
  beforeEach(() => vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", newKey()));
  afterEach(() => vi.unstubAllEnvs());

  it("round-trips and hides the value", () => {
    const stored = encryptSecret(TOKEN);
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain(TOKEN);
    expect(decryptSecret(stored)).toBe(TOKEN);
  });

  it("gives a different result each time", () => {
    expect(encryptSecret(TOKEN)).not.toBe(encryptSecret(TOKEN));
  });

  it("rejects a changed value and a wrong key", () => {
    const stored = encryptSecret(TOKEN);
    const data = Buffer.from(stored.slice("enc:v1:".length), "base64");
    data[data.length - 1] ^= 1;
    expect(() => decryptSecret(`enc:v1:${data.toString("base64")}`)).toThrow();

    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", newKey());
    expect(() => decryptSecret(stored)).toThrow();
  });

  it("still reads tokens saved before encryption, even without a key", () => {
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", "");
    expect(decryptSecret(TOKEN)).toBe(TOKEN);
  });

  it.each(["", "short", randomBytes(16).toString("base64")])("refuses to encrypt with the bad key %j", (key) => {
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", key);
    expect(() => encryptSecret(TOKEN)).toThrow("PLAID_TOKEN_ENCRYPTION_KEY");
  });
});
