import type { GuardrailErrorPayload } from "../types/domain.js";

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
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export function formatMcpJsonSuccess(payload: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

// Defensive scrub preventing accidental logging of any 64-hex private key material
export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/0x[0-9a-fA-F]{64}/g, "0x[REDACTED_KEY]");
}
