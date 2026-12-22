import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidateTag, findUnique, verifyPlaidWebhook } = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  findUnique: vi.fn(),
  verifyPlaidWebhook: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("@lib/prisma/prismaClient", () => ({ default: { plaidAccount: { findUnique } } }));
vi.mock("@lib/plaid/verifyWebhook", () => ({ verifyPlaidWebhook }));
vi.mock("@lib/plaid/syncTransactions", () => ({ syncTransactionsForAccount: vi.fn() }));
vi.mock("@lib/notifications/thresholdCheck", () => ({ checkThresholdsAndNotify: vi.fn() }));

import { POST } from "./route";

const itemWebhook = () =>
  new Request("http://localhost/api/webhooks/plaid", {
    method: "POST",
    body: JSON.stringify({ webhook_type: "ITEM", webhook_code: "LOGIN_REPAIRED", item_id: "item-1" }),
  });

describe("Plaid ITEM webhooks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    verifyPlaidWebhook.mockResolvedValue(true);
  });

  it("clears the owner's accounts cache", async () => {
    findUnique.mockResolvedValue({ userId: "user-1" });

    expect((await POST(itemWebhook())).status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith("user-accounts-user-1", { expire: 0 });
  });

  it("acknowledges unknown items without clearing anything", async () => {
    findUnique.mockResolvedValue(null);

    expect((await POST(itemWebhook())).status).toBe(200);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("ignores webhooks with an invalid signature", async () => {
    verifyPlaidWebhook.mockResolvedValue(false);

    expect((await POST(itemWebhook())).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
