import { expect, it, vi } from "vitest";
import { SUPABASE_ROOT_CA } from "./supabaseCa";

const { PrismaPg } = vi.hoisted(() => ({ PrismaPg: vi.fn() }));
vi.mock("@prisma/adapter-pg", () => ({ PrismaPg }));
vi.mock("@generated/prisma/client", () => ({ PrismaClient: vi.fn() }));

it("the app's database client verifies the server certificate", async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://user:pass@db.example.com:6543/postgres?sslmode=no-verify");
  await import("./prismaClient");

  const options = PrismaPg.mock.calls[0][0];
  expect(options.ssl).toEqual({ ca: SUPABASE_ROOT_CA, rejectUnauthorized: true });
  expect(options.connectionString).not.toContain("sslmode");
});
