import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Hex } from "viem";
import { getEnv } from "../config/env.js";

const ALGO = "aes-256-gcm";

function getMasterKey(secretHex?: string): Buffer {
  const hex = secretHex ?? getEnv().SESSION_KEY_MASTER_SECRET;
  const buf = Buffer.from(hex, "hex");
  if (buf.length !== 32) {
    throw new Error("SESSION_KEY_MASTER_SECRET must decode to 32 bytes");
  }
  return buf;
}

export function encryptPrivateKey(privateKey: Hex, secretHex?: string): string {
  const key = getMasterKey(secretHex);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(privateKey, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptPrivateKey(payload: string, secretHex?: string): Hex {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted private key envelope");
  }
  const [ivHex, tagHex, cipherHex] = parts as [string, string, string];
  const key = getMasterKey(secretHex);
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherHex, "hex")),
    decipher.final(),
  ]);
  const pk = decrypted.toString("utf8");
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new Error("Decrypted key format invalid");
  }
  return pk as Hex;
}

export function hashApprovalToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateOneTimeToken(): string {
  return randomBytes(24).toString("hex");
}
