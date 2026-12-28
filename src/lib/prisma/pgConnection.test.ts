import { X509Certificate } from "node:crypto";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { getPgConnection } from "./pgConnection";
import { SUPABASE_ROOT_CA } from "./supabaseCa";

const BASE = "postgresql://user:p%40ss@db.example.com:6543/postgres";

// What pg actually ends up using, after it merges the URL into the options.
const effectiveSsl = (url: string) =>
  (new Client(getPgConnection(url)) as unknown as { connectionParameters: { ssl: unknown } }).connectionParameters.ssl;

describe("getPgConnection", () => {
  it.each(["", "?sslmode=require", "?sslmode=no-verify", "?sslmode=disable", "?ssl=false", "?sslnegotiation=direct", "?pgbouncer=true&sslmode=require"])(
    "verifies the server with URL parameters %j",
    (query) => {
      expect(effectiveSsl(BASE + query)).toMatchObject({ ca: SUPABASE_ROOT_CA, rejectUnauthorized: true });
    }
  );

  it("keeps the credentials and other parameters", () => {
    expect(getPgConnection(`${BASE}?pgbouncer=true&sslmode=require`).connectionString).toBe(`${BASE}?pgbouncer=true`);
    expect(getPgConnection(BASE).connectionString).toBe(BASE);
  });

  it("ships the expected CA certificate", () => {
    expect(new X509Certificate(SUPABASE_ROOT_CA).fingerprint256).toBe(
      "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA"
    );
  });
});
