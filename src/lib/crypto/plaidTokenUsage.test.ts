import { beforeEach, describe, expect, it, vi } from "vitest";

// Every place that hands a stored token to Plaid must decrypt it, and every place that
// saves one must encrypt it. Add new ones here.

const TOKEN = "access-sandbox-plain";
const ID = "3f0c1a52-8f0e-4c1e-9d57-0d5a5d1f2b11";

const { plaid, db } = vi.hoisted(() => ({
  plaid: {
    accountsGet: vi.fn(), itemGet: vi.fn(), itemRemove: vi.fn(), linkTokenCreate: vi.fn(),
    transactionsGet: vi.fn(), transactionsRefresh: vi.fn(), transactionsRecurringGet: vi.fn(),
    transactionsSync: vi.fn(), itemPublicTokenExchange: vi.fn(),
  },
  db: {
    user: { findUnique: vi.fn() },
    plaidAccount: {
      findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn(), upsert: vi.fn(),
    },
    plaidSyncLock: { create: vi.fn(), deleteMany: vi.fn() },
    syncedTransaction: { findMany: vi.fn() },
    transaction: { findMany: vi.fn() },
    plaidTransactionDetail: { findMany: vi.fn() },
  },
}));
const user = { id: "user-1", email: "ada@example.com" };

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@lib/plaid/client", () => ({ plaidClient: plaid }));
vi.mock("@lib/prisma/prismaClient", () => ({ default: db }));
vi.mock("@lib/auth/getAuthorizedSessionUser", () => ({ getAuthorizedSessionUser: async () => user }));
vi.mock("@lib/auth/requireMobileUser", () => ({ requireMobileUser: async () => ({ ok: true, user }) }));

import { addAccountAction, removeAccountAction } from "../../app/accounts/actions";
import { getAccountsData } from "../../app/accounts/getAccountsData";
import { DELETE as mobileRemove } from "@api/mobile/plaid/connections/[id]/route";
import { GET as mobileConnections } from "@api/mobile/plaid/connections/route";
import { POST as mobileLinkToken } from "@api/mobile/plaid/create-link-token/route";
import { POST as webLinkToken } from "@api/plaid/createLink/route";
import { GET as duplicateCheck } from "@api/plaid/duplicateCheck/route";
import { GET as recurring } from "@api/plaid/getRecurringTransactions/route";
import { GET as itemStatus } from "@api/plaid/itemStatus/route";
import { POST as refillDetails } from "@api/plaid/refillDetails/route";
import { syncTransactionsForAccount } from "@lib/plaid/syncTransactions";
import { fetchUserTransactions, refreshUserTransactions } from "utils/serverTransactions";
import { decryptSecret } from "./decryptSecret";
import { encryptSecret } from "./encryptSecret";

const request = (body?: unknown) =>
  new Request("http://localhost/api", { method: "POST", body: body ? JSON.stringify(body) : undefined });
const stored = () => ({ accessToken: encryptSecret(TOKEN) });

type PlaidMethod = keyof typeof plaid;
const readers: [string, PlaidMethod, () => Promise<unknown>][] = [
  ["accounts page", "accountsGet", () => getAccountsData(user.id)],
  ["web remove", "itemRemove", () => removeAccountAction(ID)],
  ["web link token", "linkTokenCreate", () => webLinkToken(request({ updateMode: true, plaidAccountId: ID }))],
  ["web item status", "itemGet", () => itemStatus()],
  ["web duplicate check", "transactionsGet", () => duplicateCheck()],
  ["web details refill", "transactionsGet", () => refillDetails(request({ plaidAccountId: ID, dryRun: true }))],
  ["recurring transactions", "transactionsRecurringGet", () => recurring()],
  ["transaction refresh: item", "itemGet", () => refreshUserTransactions([stored()])],
  ["transaction refresh: refresh", "transactionsRefresh", () => refreshUserTransactions([stored()])],
  ["transaction fetch", "transactionsGet", () => fetchUserTransactions("2026-01-01", "2026-01-31", [stored()])],
  ["mobile connections", "accountsGet", () => mobileConnections(request())],
  ["mobile remove", "itemRemove", () => mobileRemove(request(), { params: Promise.resolve({ id: ID }) })],
  ["mobile link token", "linkTokenCreate", () => mobileLinkToken(request({ connectionId: ID }))],
  ["transaction sync", "transactionsSync", () => syncTransactionsForAccount(ID)],
];

describe("stored Plaid tokens", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const row = { id: ID, userId: user.id, institutionName: "Bank", itemId: "item", createdAt: new Date(0), cursor: null };
    db.user.findUnique.mockImplementation(async () => ({ accounts: [{ ...row, ...stored() }] }));
    db.plaidAccount.findMany.mockImplementation(async () => [{ ...row, ...stored() }]);
    db.plaidAccount.findFirst.mockImplementation(async () => ({ ...row, ...stored() }));
    db.plaidAccount.findUnique.mockImplementation(async () => ({ ...row, ...stored() }));
    db.plaidSyncLock.create.mockResolvedValue({ acquiredAt: new Date() });
    db.plaidSyncLock.deleteMany.mockResolvedValue({ count: 1 });
    // A purchase saved twice, 14 days apart: the duplicate check only asks Plaid about those.
    const purchase = { plaidAccountId: ID, account_id: "a", name: "Shop", amount: 5, date: "2026-12-01" };
    db.syncedTransaction.findMany.mockResolvedValue([
      { ...purchase, transaction_id: "t1", pending_transaction_id: "p1", createdAt: new Date("2026-12-01") },
      { ...purchase, transaction_id: "t2", pending_transaction_id: null, createdAt: new Date("2026-12-15") },
    ]);
    db.transaction.findMany.mockResolvedValue([]);
    db.plaidTransactionDetail.findMany.mockResolvedValue([]);
    // Only what was sent matters, so every Plaid call fails, except the one that leads to
    // a second call (an item last updated long ago is then refreshed).
    Object.values(plaid).forEach((method) => method.mockRejectedValue(new Error("stop here")));
    plaid.itemGet.mockResolvedValue({
      data: { item: {}, status: { transactions: { last_successful_update: "2020-01-01T00:00:00Z" } } },
    });
  });

  it.each(readers)("%s sends Plaid the decrypted token", async (_name, method, run) => {
    await run().catch(() => {});

    expect(plaid[method]).toHaveBeenCalled();
    for (const [args] of plaid[method].mock.calls) expect(args.access_token).toBe(TOKEN);
  });

  it("web linking saves the token encrypted", async () => {
    plaid.itemPublicTokenExchange.mockResolvedValue({ data: { access_token: TOKEN, item_id: "item" } });

    expect(await addAccountAction("public", "Bank")).toEqual({ success: true });
    const { create, update } = db.plaidAccount.upsert.mock.calls[0][0];
    for (const { accessToken } of [create, update]) {
      expect(accessToken).not.toContain(TOKEN);
      expect(decryptSecret(accessToken)).toBe(TOKEN);
    }
  });

  it("web linking does not create a Plaid connection it could not save", async () => {
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", "");

    expect(await addAccountAction("public", "Bank")).toMatchObject({ success: false });
    expect(plaid.itemPublicTokenExchange).not.toHaveBeenCalled();
  });
});
