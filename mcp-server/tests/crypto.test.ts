import { describe, expect, it } from "vitest";
import { decryptPrivateKey, encryptPrivateKey, hashApprovalToken } from "../src/security/crypto.js";
import { sanitizeErrorMessage } from "../src/security/errors.js";

describe("crypto & sanitization", () => {
  const secret = "1111111111111111111111111111111111111111111111111111111111111111";
  const wrongSecret = "2222222222222222222222222222222222222222222222222222222222222222";
  const sampleKey = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;

  it("round-trips encrypted agent keys cleanly", () => {
    const envelope = encryptPrivateKey(sampleKey, secret);
    expect(envelope).not.toContain("aaaa");
    const decrypted = decryptPrivateKey(envelope, secret);
    expect(decrypted).toBe(sampleKey);
  });

  it("rejects decryption with wrong master secret", () => {
    const envelope = encryptPrivateKey(sampleKey, secret);
    expect(() => decryptPrivateKey(envelope, wrongSecret)).toThrow();
  });

  it("hashes approval tokens deterministically", () => {
    expect(hashApprovalToken("abc123")).toBe(hashApprovalToken("abc123"));
    expect(hashApprovalToken("abc123")).not.toBe(hashApprovalToken("xyz789"));
  });

  it("scrubs 32-byte hex keys from error logs", () => {
    const msg = sanitizeErrorMessage(new Error(`Boom with ${sampleKey} leaked`));
    expect(msg).not.toContain("aaaa");
    expect(msg).toContain("0x[REDACTED_KEY]");
  });
});
