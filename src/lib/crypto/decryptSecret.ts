import { createDecipheriv } from "node:crypto";
import { ALGORITHM, ENCRYPTED_PREFIX, IV_BYTES, TAG_BYTES } from "./constants";
import { isEncrypted } from "./encryptSecret";
import { getEncryptionKey } from "./getEncryptionKey";

// Throws if the key is wrong or the value was changed.
//
// TEMPORARY: values without the prefix are returned as they are, because tokens saved
// before encryption are still plain text. Once /api/cronjob/encrypt-plaid-tokens reports
// none left, throw here instead.
export const decryptSecret = (stored: string): string => {
  if (!isEncrypted(stored)) return stored;

  const data = Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), "base64");
  const iv = data.subarray(0, IV_BYTES);
  const tag = data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, getEncryptionKey(), iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
};
