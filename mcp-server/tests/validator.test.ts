import { randomUUID } from "node:crypto";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { APPROVED_INK_CONTRACTS } from "../src/config/ink.js";
import { InMemoryGuardrailStore, setGuardrailStoreForTesting } from "../src/db/guardrails.js";
import { encryptPrivateKey } from "../src/security/crypto.js";
import { assertNoPrivateKeyFields, validateAndReserveExecution } from "../src/security/validator.js";

describe("guardrail validator", () => {
  let store: InMemoryGuardrailStore;
  const owner = privateKeyToAccount(generatePrivateKey());

  beforeEach(() => {
    store = new InMemoryGuardrailStore(false);
    const agentPriv = generatePrivateKey();
    const agent = privateKeyToAccount(agentPriv);
    const now = new Date();

    store.seedCustomSession({
      id: randomUUID(),
      main_wallet_address: owner.address,
      agent_wallet_address: agent.address,
      encrypted_agent_private_key: encryptPrivateKey(agentPriv),
      status: "active",
      daily_cap_usd: 500,
      per_tx_cap_usd: 300,
      daily_spent_usd: 0,
      spend_window_reset_at: new Date(now.getTime() + 86_400_000).toISOString(),
      max_slippage_bps: 50,
      allowed_contracts: [APPROVED_INK_CONTRACTS.DEX_ROUTER, APPROVED_INK_CONTRACTS.NADO_ENDPOINT],
      allowed_protocols: ["dex", "nado"],
      expires_at: new Date(now.getTime() + 86_400_000).toISOString(),
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
    setGuardrailStoreForTesting(store);
  });

  it("rejects privateKey or raw 64-hex key parameters", () => {
    const err1 = assertNoPrivateKeyFields({ privateKey: "abc" });
    expect(err1?.code).toBe("SECURITY_FORBIDDEN_KEY_INPUT");

    const err2 = assertNoPrivateKeyFields({
      tokenIn: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    });
    expect(err2?.code).toBe("SECURITY_HEX_SECRET_REJECTED");
  });

  it("blocks unapproved target contracts", async () => {
    const res = await validateAndReserveExecution({
      toolName: "execute_swap",
      mainWallet: owner.address,
      targetContract: "0x9999999999999999999999999999999999999999",
      protocol: "dex",
      usdAmount: 100,
      slippageBps: 30,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("GUARDRAIL_CONTRACT_NOT_ALLOWED");
  });

  it("blocks slippage exceeding maxSlippageBps", async () => {
    const res = await validateAndReserveExecution({
      toolName: "execute_swap",
      mainWallet: owner.address,
      targetContract: APPROVED_INK_CONTRACTS.DEX_ROUTER,
      protocol: "dex",
      usdAmount: 100,
      slippageBps: 200,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("GUARDRAIL_SLIPPAGE_EXCEEDED");
  });

  it("blocks cumulative spending past dailyCapUsd", async () => {
    const first = await validateAndReserveExecution({
      toolName: "execute_swap",
      mainWallet: owner.address,
      targetContract: APPROVED_INK_CONTRACTS.DEX_ROUTER,
      protocol: "dex",
      usdAmount: 300,
      slippageBps: 30,
    });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.context.remainingDailyUsd).toBe(200);

    const second = await validateAndReserveExecution({
      toolName: "execute_swap",
      mainWallet: owner.address,
      targetContract: APPROVED_INK_CONTRACTS.DEX_ROUTER,
      protocol: "dex",
      usdAmount: 250,
      slippageBps: 30,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.code).toBe("GUARDRAIL_DAILY_CAP_EXCEEDED");
      expect(second.error.details?.remainingDailyUsd).toBe(200);
    }
  });
});
