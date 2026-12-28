import { KEY_BYTES } from "./constants";

// Generate one with: openssl rand -base64 32
// Losing this key makes the stored Plaid tokens unreadable. The app could then neither
// reconnect nor remove those banks: their rows must be deleted in the database and every
// bank linked again. Keep a copy outside Vercel.
export const getEncryptionKey = (): Buffer => {
  const key = Buffer.from(process.env.PLAID_TOKEN_ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(`PLAID_TOKEN_ENCRYPTION_KEY must be ${KEY_BYTES} bytes, base64-encoded`);
  }
  return key;
};
