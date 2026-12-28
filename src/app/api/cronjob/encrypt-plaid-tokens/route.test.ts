import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { plaidAccount } = vi.hoisted(() => ({
  plaidAccount: { findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
}));

vi.mock("@lib/prisma/prismaClient", () => ({ default: { plaidAccount } }));

import { decryptSecret } from "@lib/crypto/decryptSecret";
import { POST } from "./route";

const ID = "3f0c1a52-8f0e-4c1e-9d57-0d5a5d1f2b11";
const post = (secret = "cron") =>
  new Request("http://localhost/api", { method: "POST", headers: { Authorization: `Bearer ${secret}` } });

describe("encrypt-plaid-tokens", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", "cron");
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    plaidAccount.findMany.mockResolvedValue([{ id: ID, accessToken: "access-old" }]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("rejects a wrong or unset secret", async () => {
    expect((await POST(post("wrong"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await POST(post(""))).status).toBe(401);
    expect(plaidAccount.findMany).not.toHaveBeenCalled();
  });

  it("encrypts each plain token only if it is unchanged, and never returns one", async () => {
    plaidAccount.updateMany.mockResolvedValue({ count: 1 });
    plaidAccount.count.mockResolvedValue(0);

    const res = await POST(post());
    const { where, data } = plaidAccount.updateMany.mock.calls[0][0];

    expect(where).toEqual({ id: ID, accessToken: "access-old" });
    expect(decryptSecret(data.accessToken)).toBe("access-old");
    expect(await res.json()).toEqual({ success: true, encrypted: 1, remaining: 0 });
  });

  it("changes nothing when the key is missing", async () => {
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", "");

    expect((await POST(post())).status).toBe(500);
    expect(plaidAccount.updateMany).not.toHaveBeenCalled();
  });
});
