import { SUPABASE_ROOT_CA } from "./supabaseCa";

const SSL_PARAMS = ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert", "sslnegotiation", "uselibpqcompat"];

// pg lets SSL parameters in the URL replace the whole `ssl` option, which would silently
// drop the CA below (or, with sslmode=no-verify, the verification).
const withoutSslParams = (connectionString: string): string => {
  const queryStart = connectionString.indexOf("?");
  if (queryStart === -1) return connectionString;

  const params = new URLSearchParams(connectionString.slice(queryStart + 1));
  if (!SSL_PARAMS.some((name) => params.has(name))) return connectionString;

  SSL_PARAMS.forEach((name) => params.delete(name));
  const query = params.toString();
  return connectionString.slice(0, queryStart) + (query ? `?${query}` : "");
};

// Encrypts the connection and checks that the server really is Supabase.
export const getPgConnection = (connectionString: string) => ({
  connectionString: withoutSslParams(connectionString),
  ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true },
});
