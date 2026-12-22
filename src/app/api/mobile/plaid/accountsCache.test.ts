import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidateTag, requireMobileUser, plaidAccount, plaidClient } = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  requireMobileUser: vi.fn(),
  plaidAccount: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  plaidClient: { itemPublicTokenExchange: vi.fn(), itemRemove: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@lib/auth/requireMobileUser", () => ({ requireMobileUser }));
vi.mock("@lib/prisma/prismaClient", () => ({ default: { plaidAccount } }));
vi.mock("@lib/plaid", () => ({ plaidClient }));

import { DELETE as removeConnection } from "./connections/[id]/route";
import { POST as exchange } from "./exchange-public-token/route";

const request = (body?: unknown) =>
  new Request("http://localhost/api", { method: "POST", body: body ? JSON.stringify(body) : undefined });
const exchangeBody = { publicToken: "public", institutionName: "Bank" };

describe("mobile Plaid routes invalidate the accounts cache", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requireMobileUser.mockResolvedValue({ ok: true, user: { id: "user-1" } });
    plaidClient.itemPublicTokenExchange.mockResolvedValue({ data: { access_token: "t", item_id: "i" } });
    plaidClient.itemRemove.mockResolvedValue({ data: { request_id: "r" } });
    plaidAccount.upsert.mockResolvedValue({ id: "acc", institutionName: "Bank" });
  });

  it("exchange clears the tag after linking", async () => {
    expect((await exchange(request(exchangeBody))).status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith("user-accounts-user-1", { expire: 0 });
  });

  it("exchange leaves the cache alone when another user owns the item", async () => {
    plaidAccount.findUnique.mockResolvedValue({ userId: "user-2" });

    expect((await exchange(request(exchangeBody))).status).toBe(409);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("removing a connection clears the tag", async () => {
    plaidAccount.findFirst.mockResolvedValue({ accessToken: "t" });

    const res = await removeConnection(request(), { params: Promise.resolve({ id: "acc" }) });

    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith("user-accounts-user-1", { expire: 0 });
  });
});
