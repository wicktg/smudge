import { createHash } from "node:crypto";
import { createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ink } from "viem/chains";
import { getEnv } from "../config/env.js";
import { getInkPublicClient } from "../config/ink.js";
import { getGuardrailStore } from "../db/guardrails.js";
import { decryptPrivateKey } from "../security/crypto.js";
import { sanitizeErrorMessage } from "../security/errors.js";
import type { ScopedSessionRecord } from "../types/domain.js";

export interface ScopedTxParams {
  session: ScopedSessionRecord;
  toolName: string;
  targetContract: Address;
  data: Hex;
  valueWei?: bigint;
  usdAmount: number;
  slippageBps: number | null;
}

export interface ScopedTxResult {
  dryRun: boolean;
  txHash: Hex;
  signerAddress: Address;
}

export async function sendScopedTransaction(params: ScopedTxParams): Promise<ScopedTxResult> {
  const env = getEnv();
  const store = getGuardrailStore();

  // Decrypt strictly inside local function scope only after guardrail reservation succeeded
  let decryptedKey: Hex | null = decryptPrivateKey(params.session.encrypted_agent_private_key);
  const account = privateKeyToAccount(decryptedKey);
  decryptedKey = null;

  if (account.address.toLowerCase() !== params.session.agent_wallet_address.toLowerCase()) {
    await store.refundSpend(params.session.id, params.usdAmount);
    throw new Error("Scoped key integrity mismatch.");
  }

  if (env.DRY_RUN) {
    const syntheticHash = ("0x" +
      createHash("sha256")
        .update(`${params.session.id}:${params.targetContract}:${params.data}:${Date.now()}`)
        .digest("hex")) as Hex;

    await store.logAuditEvent({
      sessionId: params.session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "approved",
      txHash: syntheticHash,
    });

    return {
      dryRun: true,
      txHash: syntheticHash,
      signerAddress: account.address,
    };
  }

  try {
    const publicClient = getInkPublicClient();

    // Simulate calldata before broadcasting live transaction
    await publicClient.call({
      account: account.address,
      to: params.targetContract,
      data: params.data,
      value: params.valueWei ?? 0n,
    });

    const walletClient = createWalletClient({
      account,
      chain: ink,
      transport: http(env.INK_RPC_URL),
    });

    const txHash = await walletClient.sendTransaction({
      to: params.targetContract,
      data: params.data,
      value: params.valueWei ?? 0n,
    });

    await store.logAuditEvent({
      sessionId: params.session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "approved",
      txHash,
    });

    return {
      dryRun: false,
      txHash,
      signerAddress: account.address,
    };
  } catch (err) {
    await store.refundSpend(params.session.id, params.usdAmount);
    const cleanMsg = sanitizeErrorMessage(err);
    await store.logAuditEvent({
      sessionId: params.session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "failed",
      blockReason: cleanMsg,
    });
    throw new Error(`Execution failed before broadcast: ${cleanMsg}`);
  }
}
