import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { APPROVED_INK_CONTRACTS } from "./config";
import { encryptPrivateKey, generateOneTimeToken, hashApprovalToken } from "./crypto";

export type SessionStatus = "active" | "paused" | "revoked" | "expired";
export type ApprovalAction = "create" | "update" | "pause" | "resume" | "revoke";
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

export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getSessionForMainWallet(
  mainWallet: string
): Promise<ScopedSessionRecord | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from("scoped_sessions")
    .select("*")
    .ilike("main_wallet_address", mainWallet)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Supabase session query failed: ${error.message}`);
  return (data as ScopedSessionRecord | null) ?? null;
}

export async function getActiveDefaultSession(): Promise<ScopedSessionRecord | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from("scoped_sessions")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Supabase active session query failed: ${error.message}`);
  return (data as ScopedSessionRecord | null) ?? null;
}

export async function createScopedSession(params: {
  mainWalletAddress: string;
  dailyCapUsd: number;
  perTxCapUsd: number;
  maxSlippageBps: number;
  allowedProtocols: AllowedProtocol[];
  expiryDays: number;
}): Promise<ScopedSessionRecord> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured on the server.");

  const agentPrivateKey = generatePrivateKey();
  const agentAccount = privateKeyToAccount(agentPrivateKey);
  const encrypted = encryptPrivateKey(agentPrivateKey);

  const allowedContracts: string[] = [];
  if (params.allowedProtocols.includes("dex")) {
    allowedContracts.push(APPROVED_INK_CONTRACTS.DEX_ROUTER);
  }
  if (params.allowedProtocols.includes("nado")) {
    allowedContracts.push(APPROVED_INK_CONTRACTS.NADO_ENDPOINT);
  }
  if (params.allowedProtocols.includes("xstocks")) {
    allowedContracts.push(APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER);
  }

  const now = Date.now();
  const resetAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  const expiresAt = new Date(now + params.expiryDays * 24 * 60 * 60 * 1000).toISOString();

  // Supersede prior active sessions for the same primary wallet
  await sb
    .from("scoped_sessions")
    .update({ status: "revoked", updated_at: new Date(now).toISOString() })
    .ilike("main_wallet_address", params.mainWalletAddress)
    .eq("status", "active");

  const { data, error } = await sb
    .from("scoped_sessions")
    .insert({
      main_wallet_address: params.mainWalletAddress,
      agent_wallet_address: agentAccount.address,
      encrypted_agent_private_key: encrypted,
      status: "active",
      daily_cap_usd: params.dailyCapUsd,
      per_tx_cap_usd: params.perTxCapUsd,
      daily_spent_usd: 0,
      spend_window_reset_at: resetAt,
      max_slippage_bps: params.maxSlippageBps,
      allowed_contracts: allowedContracts,
      allowed_protocols: params.allowedProtocols,
      expires_at: expiresAt,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(`Failed to persist scoped session: ${error?.message ?? "unknown error"}`);
  }
  return data as ScopedSessionRecord;
}

export async function reserveDailySpend(params: {
  sessionId: string;
  targetContract: string;
  protocol: AllowedProtocol;
  usdAmount: number;
  slippageBps: number | null;
}) {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured on the server.");
  const { data, error } = await sb.rpc("reserve_daily_spend", {
    p_session_id: params.sessionId,
    p_target_contract: params.targetContract,
    p_protocol: params.protocol,
    p_usd_amount: params.usdAmount,
    p_slippage_bps: params.slippageBps,
  });
  if (error) throw new Error(`Supabase reserve_daily_spend failed: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    allowed: Boolean(row?.allowed),
    errorCode: (row?.error_code as string | null) ?? null,
    errorMessage: (row?.error_message as string | null) ?? null,
    remainingDailyUsd: Number(row?.remaining_daily_usd ?? 0),
  };
}

export async function refundDailySpend(sessionId: string, usdAmount: number) {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.rpc("refund_daily_spend", {
    p_session_id: sessionId,
    p_usd_amount: usdAmount,
  });
}

export async function createApprovalRequest(params: {
  sessionId: string | null;
  mainWalletAddress: string;
  action: ApprovalAction;
  proposedLimits: ApprovalRequestRecord["proposed_limits"];
}) {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured on the server.");
  const rawToken = generateOneTimeToken();
  const tokenHash = hashApprovalToken(rawToken);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  const { error } = await sb.from("approval_requests").insert({
    session_id: params.sessionId,
    main_wallet_address: params.mainWalletAddress,
    token_hash: tokenHash,
    action: params.action,
    proposed_limits: params.proposedLimits,
    expires_at: expiresAt,
  });
  if (error) throw new Error(`Failed to create approval request: ${error.message}`);
  return { rawToken, expiresAt };
}

export async function getApprovalPreview(rawToken: string) {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const tokenHash = hashApprovalToken(rawToken);
  const { data } = await sb
    .from("approval_requests")
    .select("*")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  return (data as ApprovalRequestRecord | null) ?? null;
}

export async function consumeApprovalRequest(rawToken: string, signerAddress: string) {
  const sb = getSupabaseClient();
  if (!sb) return { ok: false, reason: "Supabase is not configured." };
  const tokenHash = hashApprovalToken(rawToken);

  const { data: req, error } = await sb
    .from("approval_requests")
    .select("*")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !req) return { ok: false, reason: "Approval token not found." };
  const approval = req as ApprovalRequestRecord;
  if (approval.used_at) return { ok: false, reason: "Approval token has already been used." };
  if (Date.now() > Date.parse(approval.expires_at)) {
    return { ok: false, reason: "Approval token has expired." };
  }
  if (approval.main_wallet_address.toLowerCase() !== signerAddress.toLowerCase()) {
    return { ok: false, reason: "Connected wallet does not match session owner." };
  }

  await sb
    .from("approval_requests")
    .update({ used_at: new Date().toISOString() })
    .eq("id", approval.id);

  if (!approval.session_id) return { ok: false, reason: "Target session not linked." };

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (approval.action === "pause") updates.status = "paused";
  else if (approval.action === "resume") updates.status = "active";
  else if (approval.action === "revoke") updates.status = "revoked";
  else if (approval.action === "update") {
    if (approval.proposed_limits.dailyCapUsd !== undefined) {
      updates.daily_cap_usd = approval.proposed_limits.dailyCapUsd;
    }
    if (approval.proposed_limits.perTxCapUsd !== undefined) {
      updates.per_tx_cap_usd = approval.proposed_limits.perTxCapUsd;
    }
    if (approval.proposed_limits.maxSlippageBps !== undefined) {
      updates.max_slippage_bps = approval.proposed_limits.maxSlippageBps;
    }
    if (approval.proposed_limits.expiresAt !== undefined) {
      updates.expires_at = approval.proposed_limits.expiresAt;
    }
  }

  const { data: updated, error: updateErr } = await sb
    .from("scoped_sessions")
    .update(updates)
    .eq("id", approval.session_id)
    .select("*")
    .single();

  if (updateErr || !updated) {
    return { ok: false, reason: "Failed to apply guardrail update." };
  }
  return { ok: true, session: updated as ScopedSessionRecord };
}

export async function logAuditEvent(entry: {
  sessionId: string | null;
  toolName: string;
  targetContract?: string;
  usdAmount?: number;
  slippageBps?: number;
  decision: "approved" | "blocked" | "failed";
  blockReason?: string;
  txHash?: string;
}) {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from("execution_audit_log").insert({
    session_id: entry.sessionId,
    tool_name: entry.toolName,
    target_contract: entry.targetContract ?? null,
    usd_amount: entry.usdAmount ?? null,
    slippage_bps: entry.slippageBps ?? null,
    decision: entry.decision,
    block_reason: entry.blockReason ?? null,
    tx_hash: entry.txHash ?? null,
  });
}
