import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthorizedSessionUser, upsert } = vi.hoisted(() => ({
  getAuthorizedSessionUser: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@lib/auth/getAuthorizedSessionUser", () => ({ getAuthorizedSessionUser }));
vi.mock("@lib/prisma/prismaClient", () => ({ default: { expenseThreshold: { upsert } } }));

import { GET } from "./route";

describe("GET /api/prisma/thresholds/get", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("answers 401 without touching the database when the user is not authorized", async () => {
    getAuthorizedSessionUser.mockResolvedValue(null);

    expect((await GET()).status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("reads only the authorized user's row and never changes an existing one", async () => {
    getAuthorizedSessionUser.mockResolvedValue({ id: "user-1", email: "ada@example.com" });
    upsert.mockResolvedValue({ userId: "user-1", groceries: 400 });

    const response = await GET();

    expect(await response.json()).toEqual({ success: true, response: { userId: "user-1", groceries: 400 } });
    expect(upsert).toHaveBeenCalledExactlyOnceWith({
      where: { userId: "user-1" },
      update: {},
      create: { userId: "user-1" },
    });
  });
});
