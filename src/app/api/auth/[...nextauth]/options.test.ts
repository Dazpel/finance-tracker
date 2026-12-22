import { describe, expect, it } from "vitest";
import { getServerSession } from "next-auth";
import { encode } from "next-auth/jwt";
import { options } from "./options";

const secret = "test-secret";

describe("NextAuth options", () => {
  it("sends only the name and email to the browser", async () => {
    // Tokens issued before the callbacks were removed still carry `role`.
    const token = await encode({
      token: { sub: "google-1", name: "Ada", email: "ada@example.com", role: "Google User" },
      secret,
    });

    // The (req, res, options) form runs the same handler as /api/auth/session.
    const req = { headers: {}, cookies: { "next-auth.session-token": token } };
    const res = { getHeader: () => undefined, setHeader: () => undefined };
    const session = await getServerSession(req as never, res as never, { ...options, secret });

    expect(JSON.parse(JSON.stringify(session))).toEqual({
      user: { name: "Ada", email: "ada@example.com" },
      expires: expect.any(String),
    });
  });

  it("does not copy the Google picture into the user", () => {
    const [google] = options.providers as unknown as {
      options: { profile: (profile: Record<string, string>) => unknown };
    }[];

    expect(
      google.options.profile({ sub: "google-1", name: "Ada", email: "ada@example.com", picture: "https://x/y.png" })
    ).toEqual({ id: "google-1", name: "Ada", email: "ada@example.com" });
  });
});
