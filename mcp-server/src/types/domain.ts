export type SessionStatus = "active" | "paused" | "revoked" | "expired";
export type ApprovalAction = "create" | "update" | "pause" | "resume" | "revoke";
export type ExecutionDecision = "approved" | "blocked" | "failed";
export type AllowedProtocol = "nado" | "xstocks" | "dex";

export interface ScopedSessionRecord {
  id: string;
  main_wallet_address: string;
  agent_wallet_address: string;
  encrypted_agent_private_key: string;
  status: SessionStatus;
  daily_cap_usd: number;
  per_tx_cap_usd: number;
  daily_spent_usd: number;
  spend_window_reset_at: string;
  max_slippage_bps: number;
  allowed_contracts: string[];
  allowed_protocols: AllowedProtocol[];
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface ApprovalRequestRecord {
  id: string;
  session_id: string | null;
  main_wallet_address: string;
  token_hash: string;
  action: ApprovalAction;
  proposed_limits: {
    dailyCapUsd?: number;
    perTxCapUsd?: number;
    maxSlippageBps?: number;
    allowedContracts?: string[];
    allowedProtocols?: AllowedProtocol[];
    expiresAt?: string;
  };
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface ReserveSpendResult {
  allowed: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  remainingDailyUsd: number;
}

export interface GuardrailErrorPayload {
  ok: false;
  blocked: true;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
