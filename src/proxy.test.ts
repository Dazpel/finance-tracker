import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getRedirectUrl, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { encode } from "next-auth/jwt";
import nextConfig from "../next.config.js";
import { config, proxy } from "./proxy";

const ORIGIN = "http://localhost:3000";
const secret = "test-secret";

const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig, url });
const request = (path: string, token?: string) =>
  new NextRequest(`${ORIGIN}${path}`, {
    headers: token ? { cookie: `next-auth.session-token=${token}` } : {},
  });
const passesThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

beforeAll(() => {
  vi.stubEnv("NEXTAUTH_SECRET", secret);
  vi.stubEnv("NEXTAUTH_URL", ORIGIN);
  return () => vi.unstubAllEnvs();
});

describe("proxy matcher", () => {
  it.each([
    "/api/cronjob/weekly-report",
    "/api/cronjob/sync-plaid-transactions",
    "/api/webhooks/plaid",
    "/api/mobile/me",
    "/api/mobile/reports/by-month/2026-01",
    "/api/push-tokens",
    "/api/mcp",
    "/.well-known/oauth-protected-resource",
    "/_next/static/chunks/main.js",
    "/_next/image?url=%2Flogo.png&w=64&q=75",
    "/favicon.ico",
  ])("skips %s", (url) => {
    expect(matches(url)).toBe(false);
  });

  it.each([
    "/",
    "/accounts",
    "/accounts.rsc",
    "/api/auth/signin",
    "/api/plaid/createLink",
    "/api/prisma/reports/create",
    "/api/mobilex",
    "/api/mobile-admin/users",
    "/api/cronjobs",
    "/api/webhooksfoo",
    "/api/push-tokensfoo",
    "/api/mcpx",
    "/.well-knownfoo",
    "/xwell-known/oauth-protected-resource",
    "/connect",
    "/connect?external_auth_id=abc",
    "/_next/staticfoo",
    "/_next/imagefoo",
    "/_next/data/build/accounts.json",
    "/favicon.icofoo",
    "/favicon.ico/accounts",
    "/faviconxico",
    "/accounts/favicon.ico",
    "/accounts/api/mobile/me",
    "/accounts/_next/static/x.js",
  ])("runs on %s", (url) => {
    expect(matches(url)).toBe(true);
  });
});

describe("proxy when signed out", () => {
  it.each(["/api/plaid/createLink", "/api/prisma/reports/create", "/api/mobilex", "/api/authfoo", "/api"])(
    "answers 401 JSON on %s",
    async (path) => {
      const response = await proxy(request(path));

      expect(response.status).toBe(401);
      expect(getRedirectUrl(response)).toBeNull();
      expect(await response.json()).toEqual({ success: false, error: "Unauthorized" });
    }
  );

  it.each(["/", "/accounts", "/reports/details?id=1&x=2", "/apifoo", "/_next/staticfoo", "/favicon.icofoo"])(
    "redirects %s to sign-in and keeps the destination",
    async (path) => {
      const location = new URL(getRedirectUrl(await proxy(request(path)))!);

      expect(location.origin + location.pathname).toBe(`${ORIGIN}/api/auth/signin`);
      expect(location.searchParams.get("callbackUrl")).toBe(path);
    }
  );

  it.each(["/api/auth/signin", "/api/auth/callback/google", "/api/auth/session"])("lets %s through", async (path) => {
    expect(passesThrough(await proxy(request(path)))).toBe(true);
  });

  it.each([
    ["malformed", async () => "not-a-token"],
    ["signed with another secret", () => encode({ token: { email: "a@b.c" }, secret: "other" })],
    ["expired", () => encode({ token: { email: "a@b.c" }, secret, maxAge: -3600 })],
  ])("rejects a token that is %s", async (_label, makeToken) => {
    expect((await proxy(request("/api/plaid/createLink", await makeToken()))).status).toBe(401);
  });
});

describe("proxy when signed in", () => {
  it.each(["/accounts", "/api/plaid/createLink"])("lets %s through", async (path) => {
    const token = await encode({ token: { email: "ada@example.com" }, secret });

    expect(passesThrough(await proxy(request(path, token)))).toBe(true);
  });
});
