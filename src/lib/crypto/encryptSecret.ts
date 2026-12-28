import { createCipheriv, randomBytes } from "node:crypto";
import { ALGORITHM, ENCRYPTED_PREFIX, IV_BYTES, TAG_BYTES } from "./constants";
import { getEncryptionKey } from "./getEncryptionKey";

export const isEncrypted = (value: string): boolean => value.startsWith(ENCRYPTED_PREFIX);

// Format: enc:v1:base64(iv | auth tag | ciphertext). The IV is random for every call.
export const encryptSecret = (plaintext: string): string => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, getEncryptionKey(), iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ENCRYPTED_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
};
