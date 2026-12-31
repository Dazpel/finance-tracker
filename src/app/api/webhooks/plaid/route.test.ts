import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  revalidateTag,
  after,
  findUnique,
  verifyPlaidWebhook,
  syncTransactionsForAccount,
  checkThresholdsAndNotify,
} = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  after: vi.fn(),
  findUnique: vi.fn(),
  verifyPlaidWebhook: vi.fn(),
  syncTransactionsForAccount: vi.fn(),
  checkThresholdsAndNotify: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after,
}));
vi.mock("@lib/prisma/prismaClient", () => ({ default: { plaidAccount: { findUnique } } }));
vi.mock("@lib/plaid/verifyWebhook", () => ({ verifyPlaidWebhook }));
vi.mock("@lib/plaid/syncTransactions", () => ({ syncTransactionsForAccount }));
vi.mock("@lib/notifications/thresholdCheck", () => ({ checkThresholdsAndNotify }));

import { POST } from "./route";

const itemWebhook = () =>
  new Request("http://localhost/api/webhooks/plaid", {
    method: "POST",
    body: JSON.stringify({ webhook_type: "ITEM", webhook_code: "LOGIN_REPAIRED", item_id: "item-1" }),
  });

describe("Plaid ITEM webhooks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    verifyPlaidWebhook.mockResolvedValue("valid");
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
    verifyPlaidWebhook.mockResolvedValue("invalid");

    expect((await POST(itemWebhook())).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

const syncWebhook = () =>
  new Request("http://localhost/api/webhooks/plaid", {
    method: "POST",
    body: JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "item-1" }),
  });

describe("Plaid TRANSACTIONS webhooks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    verifyPlaidWebhook.mockResolvedValue("valid");
    findUnique.mockResolvedValue({ id: "account-1", userId: "user-1" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers 200 after a sync and then checks thresholds", async () => {
    syncTransactionsForAccount.mockResolvedValue({ skipped: false });

    expect((await POST(syncWebhook())).status).toBe(200);
    expect(syncTransactionsForAccount).toHaveBeenCalledExactlyOnceWith("account-1");
    expect(checkThresholdsAndNotify).not.toHaveBeenCalled();

    expect(after).toHaveBeenCalledOnce();
    await after.mock.calls[0][0]();
    expect(checkThresholdsAndNotify).toHaveBeenCalledExactlyOnceWith("user-1", expect.any(Date));
  });

  it("answers 500 when the sync fails so Plaid resends", async () => {
    syncTransactionsForAccount.mockRejectedValue(new Error("sync failed"));

    expect((await POST(syncWebhook())).status).toBe(500);
    expect(after).not.toHaveBeenCalled();
  });

  it("answers 503 when another sync holds the lock", async () => {
    syncTransactionsForAccount.mockResolvedValue({ skipped: true });

    expect((await POST(syncWebhook())).status).toBe(503);
    expect(after).not.toHaveBeenCalled();
  });

  it("answers 503 when the signing key cannot be fetched", async () => {
    verifyPlaidWebhook.mockResolvedValue("unavailable");

    expect((await POST(syncWebhook())).status).toBe(503);
    expect(syncTransactionsForAccount).not.toHaveBeenCalled();
  });
});
