import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Hex } from "viem";

const ALGO = "aes-256-gcm";
const FALLBACK_DEV_SECRET =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function getMasterKey(): Buffer {
  const hex = process.env.SESSION_KEY_MASTER_SECRET?.trim() || FALLBACK_DEV_SECRET;
  const buf = Buffer.from(hex, "hex");
  if (buf.length !== 32) {
    throw new Error("SESSION_KEY_MASTER_SECRET must be a 64-character hex string (32 bytes).");
  }
  return buf;
}

export function encryptPrivateKey(privateKey: Hex): string {
  const key = getMasterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(privateKey, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptPrivateKey(payload: string): Hex {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted session key format.");
  }
  const [ivHex, tagHex, cipherHex] = parts as [string, string, string];
  const key = getMasterKey();
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherHex, "hex")),
    decipher.final(),
  ]);
  const pk = decrypted.toString("utf8");
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new Error("Decrypted key validation failed.");
  }
  return pk as Hex;
}

export function hashApprovalToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateOneTimeToken(): string {
  return randomBytes(24).toString("hex");
}

export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/0x[0-9a-fA-F]{64}/g, "0x[REDACTED_KEY]");
}
