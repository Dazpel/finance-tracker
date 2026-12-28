export const ALGORITHM = "aes-256-gcm";
export const KEY_BYTES = 32;
export const IV_BYTES = 12;
export const TAG_BYTES = 16;

// Marks an encrypted value and its format, so a later format or key can use "enc:v2:".
export const ENCRYPTED_PREFIX = "enc:v1:";
