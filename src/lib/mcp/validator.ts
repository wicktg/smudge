import { isAddress } from "viem";
import { PRODUCTION_BASE_URL } from "./config";
import {
  getActiveDefaultSession,
  getSessionForMainWallet,
  getSupabaseClient,
  logAuditEvent,
  reserveDailySpend,
  type AllowedProtocol,
  type ScopedSessionRecord,
} from "./supabase";

export interface GuardrailErrorPayload {
  ok: false;
  blocked: true;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export function makeGuardrailError(
  code: string,
  message: string,
  details?: Record<string, unknown>
): GuardrailErrorPayload {
  return {
    ok: false,
    blocked: true,
    code,
    message,
    ...(details ? { details } : {}),
  };
}

export function formatMcpJsonError(payload: GuardrailErrorPayload) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export function formatMcpJsonSuccess(payload: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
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
    if (typeof val === "string" && /^0x[0-9a-fA-F]{64}$/.test(val.trim()) && key !== "txHash") {
      return makeGuardrailError(
        "SECURITY_HEX_SECRET_REJECTED",
        `Raw 32-byte key material rejected in parameter "${key}".`
      );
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
  baseUrl?: string;
}): Promise<
  | { ok: true; context: { session: ScopedSessionRecord; remainingDailyUsd: number } }
  | { ok: false; error: GuardrailErrorPayload }
> {
  if (!getSupabaseClient()) {
    return {
      ok: false,
      error: makeGuardrailError(
        "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
        "Supabase credentials (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) are not configured on this deployment."
      ),
    };
  }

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
        "Transaction USD notional must be greater than zero."
      ),
    };
  }

  const session = params.mainWallet
    ? await getSessionForMainWallet(params.mainWallet)
    : await getActiveDefaultSession();

  if (!session) {
    const setupUrl = `${params.baseUrl ?? PRODUCTION_BASE_URL}/session`;
    await logAuditEvent({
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
        `No active scoped session found. Create one cleanly in your browser at ${setupUrl}`,
        { setupUrl }
      ),
    };
  }

  const reservation = await reserveDailySpend({
    sessionId: session.id,
    targetContract: params.targetContract,
    protocol: params.protocol,
    usdAmount: params.usdAmount,
    slippageBps: params.slippageBps,
  });

  if (!reservation.allowed) {
    const code = reservation.errorCode ?? "GUARDRAIL_BLOCKED";
    const msg = reservation.errorMessage ?? "Execution rejected by guardrail policy.";

    await logAuditEvent({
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
    context: { session, remainingDailyUsd: reservation.remainingDailyUsd },
  };
}
