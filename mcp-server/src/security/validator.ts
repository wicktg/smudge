import { isAddress } from "viem";
import { getGuardrailStore } from "../db/guardrails.js";
import type {
  AllowedProtocol,
  GuardrailErrorPayload,
  ScopedSessionRecord,
} from "../types/domain.js";
import { makeGuardrailError } from "./errors.js";

export interface ValidatedExecutionContext {
  session: ScopedSessionRecord;
  remainingDailyUsd: number;
}

export function assertNoPrivateKeyFields(input: Record<string, unknown>): GuardrailErrorPayload | null {
  const forbiddenKeys = ["privateKey", "private_key", "seedPhrase", "mnemonic", "secretKey"];
  for (const key of Object.keys(input)) {
    if (forbiddenKeys.includes(key)) {
      return makeGuardrailError(
        "SECURITY_FORBIDDEN_KEY_INPUT",
        "Primary wallet private keys and seed phrases are never accepted by Smudge MCP."
      );
    }
    const val = input[key];
    if (typeof val === "string" && /^0x[0-9a-fA-F]{64}$/.test(val.trim())) {
      // Allow legitimate txHash parameters when key name is txHash, reject raw keys elsewhere
      if (key !== "txHash") {
        return makeGuardrailError(
          "SECURITY_HEX_SECRET_REJECTED",
          `Raw 32-byte key material rejected in parameter "${key}".`
        );
      }
    }
  }
  return null;
}

export async function validateAndReserveExecution(params: {
  toolName: string;
  mainWallet?: string;
  targetContract: string;
  protocol: AllowedProtocol;
  usdAmount: number;
  slippageBps: number | null;
}): Promise<
  | { ok: true; context: ValidatedExecutionContext }
  | { ok: false; error: GuardrailErrorPayload }
> {
  const store = getGuardrailStore();

  if (!isAddress(params.targetContract)) {
    return {
      ok: false,
      error: makeGuardrailError(
        "GUARDRAIL_INVALID_TARGET_CONTRACT",
        `Invalid Ink Chain contract address: ${params.targetContract}`
      ),
    };
  }

  if (!Number.isFinite(params.usdAmount) || params.usdAmount <= 0) {
    return {
      ok: false,
      error: makeGuardrailError(
        "GUARDRAIL_INVALID_AMOUNT",
        "Transaction USD amount must be greater than zero."
      ),
    };
  }

  const session = params.mainWallet
    ? await store.getSessionForMainWallet(params.mainWallet)
    : await store.getActiveDefaultSession();

  if (!session) {
    await store.logAuditEvent({
      sessionId: null,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "blocked",
      blockReason: "GUARDRAIL_SESSION_NOT_FOUND",
    });

    return {
      ok: false,
      error: makeGuardrailError(
        "GUARDRAIL_SESSION_NOT_FOUND",
        "No active scoped session found for this wallet."
      ),
    };
  }

  const reservation = await store.reserveSpend({
    sessionId: session.id,
    targetContract: params.targetContract,
    protocol: params.protocol,
    usdAmount: params.usdAmount,
    slippageBps: params.slippageBps,
  });

  if (!reservation.allowed) {
    const code = reservation.errorCode ?? "GUARDRAIL_BLOCKED";
    const msg = reservation.errorMessage ?? "Execution rejected by guardrail policy.";

    await store.logAuditEvent({
      sessionId: session.id,
      toolName: params.toolName,
      targetContract: params.targetContract,
      usdAmount: params.usdAmount,
      slippageBps: params.slippageBps ?? undefined,
      decision: "blocked",
      blockReason: code,
    });

    return {
      ok: false,
      error: makeGuardrailError(code, msg, {
        requestedUsd: params.usdAmount,
        remainingDailyUsd: reservation.remainingDailyUsd,
        targetContract: params.targetContract,
        expiresAt: session.expires_at,
      }),
    };
  }

  return {
    ok: true,
    context: {
      session,
      remainingDailyUsd: reservation.remainingDailyUsd,
    },
  };
}
