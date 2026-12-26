import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { APPROVED_INK_CONTRACTS } from "./config";
import { encryptPrivateKey } from "./crypto";

const mcpScopeStorage = new AsyncLocalStorage<string | null>();

export function deriveMcpScopeId(rawToken: string | null | undefined): string | null {
  const trimmed = rawToken?.trim();
  if (!trimmed) return null;
  const hash = createHash("sha256").update(trimmed).digest("hex").slice(0, 32);
  return `scope:${hash}`;
}

export function extractMcpScopeFromRequest(req: Request): string | null {
  const headerKey = req.headers.get("x-smudge-key");
  if (headerKey?.trim()) return deriveMcpScopeId(headerKey);
  try {
    const url = new URL(req.url);
    const paramKey =
      url.searchParams.get("k") ||
      url.searchParams.get("key") ||
      url.searchParams.get("session") ||
      url.searchParams.get("u");
    if (paramKey?.trim()) return deriveMcpScopeId(paramKey);
  } catch {
    // ignore URL parse error
  }
  return null;
}

export function runWithMcpScope<T>(scopeId: string | null, fn: () => Promise<T>): Promise<T> {
  return mcpScopeStorage.run(scopeId, fn);
}

export function getCurrentMcpScope(): string | null {
  return mcpScopeStorage.getStore() ?? null;
}

export type SessionStatus = "active" | "paused" | "revoked" | "expired";
export type UpdateAction = "update" | "pause" | "resume" | "revoke";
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

export type SupabaseKeyRole = "service_role" | "anon_key_wrong" | "publishable_key_wrong" | "unknown" | "missing";

export function inspectSupabaseKeyRole(rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()): SupabaseKeyRole {
  if (!rawKey) return "missing";
  if (rawKey.startsWith("sb_publishable_")) return "publishable_key_wrong";
  if (rawKey.startsWith("sb_secret_")) return "service_role";
  const parts = rawKey.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { role?: string };
      if (payload.role === "service_role") return "service_role";
      if (payload.role === "anon" || payload.role === "authenticated") return "anon_key_wrong";
    } catch {
      return "unknown";
    }
  }
  return "unknown";
}

export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getSessionForWallet(
  walletAddress: string
): Promise<ScopedSessionRecord | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const scopeId = getCurrentMcpScope();
  let query = sb
    .from("scoped_sessions")
    .select("*")
    .ilike("agent_wallet_address", walletAddress);

  if (scopeId) {
    query = query.eq("main_wallet_address", scopeId);
  } else {
    query = query.not("main_wallet_address", "like", "scope:%");
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Supabase session query failed: ${error.message}`);
  return (data as ScopedSessionRecord | null) ?? null;
}

export async function getActiveDefaultSession(): Promise<ScopedSessionRecord | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const scopeId = getCurrentMcpScope();

  if (scopeId) {
    const { data, error } = await sb
      .from("scoped_sessions")
      .select("*")
      .eq("status", "active")
      .eq("main_wallet_address", scopeId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Supabase active session query failed: ${error.message}`);
    return (data as ScopedSessionRecord | null) ?? null;
  }

  const { data, error } = await sb
    .from("scoped_sessions")
    .select("*")
    .eq("status", "active")
    .not("main_wallet_address", "like", "scope:%")
    .order("updated_at", { ascending: false })
    .limit(2);
  if (error) throw new Error(`Supabase active session query failed: ${error.message}`);
  if (!data || data.length === 0) return null;
  if (data.length > 1) {
    throw new Error(
      "Multiple active unscoped wallets exist on the shared endpoint. Pass walletAddress explicitly or connect using your private ?k= connector URL from https://smudgemcp.xyz."
    );
  }
  return data[0] as ScopedSessionRecord;
}

export async function getLatestManageableSession(): Promise<ScopedSessionRecord | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const scopeId = getCurrentMcpScope();

  if (scopeId) {
    const { data, error } = await sb
      .from("scoped_sessions")
      .select("*")
      .in("status", ["active", "paused"])
      .eq("main_wallet_address", scopeId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Supabase session query failed: ${error.message}`);
    return (data as ScopedSessionRecord | null) ?? null;
  }

  const { data, error } = await sb
    .from("scoped_sessions")
    .select("*")
    .in("status", ["active", "paused"])
    .not("main_wallet_address", "like", "scope:%")
    .order("updated_at", { ascending: false })
    .limit(2);
  if (error) throw new Error(`Supabase session query failed: ${error.message}`);
  if (!data || data.length === 0) return null;
  if (data.length > 1) {
    throw new Error(
      "Multiple unscoped wallets exist on the shared endpoint. Pass walletAddress explicitly or connect using your private ?k= connector URL from https://smudgemcp.xyz."
    );
  }
  return data[0] as ScopedSessionRecord;
}

function buildAllowedContracts(protocols: AllowedProtocol[]): string[] {
  const allowed: string[] = [];
  if (protocols.includes("dex")) allowed.push(APPROVED_INK_CONTRACTS.DEX_ROUTER);
  if (protocols.includes("nado")) allowed.push(APPROVED_INK_CONTRACTS.NADO_ENDPOINT);
  if (protocols.includes("xstocks")) allowed.push(APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER);
  return allowed;
}

export async function connectDedicatedWalletSession(params: {
  agentPrivateKey: Hex;
  dailyCapUsd: number;
  perTxCapUsd: number;
  maxSlippageBps: number;
  allowedProtocols: AllowedProtocol[];
  expiryDays: number;
}): Promise<ScopedSessionRecord> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase credentials are not configured on the server.");

  const keyRole = inspectSupabaseKeyRole();
  if (keyRole === "anon_key_wrong" || keyRole === "publishable_key_wrong") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is set to a public/anon key instead of the service_role secret key. Replace SUPABASE_SERVICE_ROLE_KEY with the service_role (or sb_secret_) key from Supabase Dashboard -> Settings -> API Keys and redeploy."
    );
  }

  const account = privateKeyToAccount(params.agentPrivateKey);
  const encrypted = encryptPrivateKey(params.agentPrivateKey);
  const allowedContracts = buildAllowedContracts(params.allowedProtocols);

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const resetAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  const expiresAt = new Date(now + params.expiryDays * 24 * 60 * 60 * 1000).toISOString();

  const scopeId = getCurrentMcpScope();
  const ownerScope = scopeId ?? account.address;

  // Only pause previous active sessions belonging to THIS scoped connector URL (never other users)
  if (scopeId) {
    await sb
      .from("scoped_sessions")
      .update({ status: "paused", updated_at: nowIso })
      .eq("status", "active")
      .eq("main_wallet_address", scopeId)
      .neq("agent_wallet_address", account.address);
  }

  const { data: existing } = await sb
    .from("scoped_sessions")
    .select("id")
    .ilike("agent_wallet_address", account.address)
    .maybeSingle();

  if (existing?.id) {
    const { data, error } = await sb
      .from("scoped_sessions")
      .update({
        main_wallet_address: ownerScope,
        agent_wallet_address: account.address,
        encrypted_agent_private_key: encrypted,
        status: "active",
        daily_cap_usd: params.dailyCapUsd,
        per_tx_cap_usd: params.perTxCapUsd,
        max_slippage_bps: params.maxSlippageBps,
        allowed_contracts: allowedContracts,
        allowed_protocols: params.allowedProtocols,
        expires_at: expiresAt,
        updated_at: nowIso,
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update agent wallet session: ${error?.message ?? "unknown error"}`);
    }
    return data as ScopedSessionRecord;
  }

  const { data, error } = await sb
    .from("scoped_sessions")
    .insert({
      main_wallet_address: ownerScope,
      agent_wallet_address: account.address,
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
    const msg = error?.message ?? "unknown error";
    if (msg.toLowerCase().includes("row-level security")) {
      throw new Error(
        `Failed to store dedicated agent wallet: ${msg}. Verify SUPABASE_SERVICE_ROLE_KEY is set to the Supabase service_role (or sb_secret_) key, not the anon/publishable key.`
      );
    }
    throw new Error(`Failed to store dedicated agent wallet: ${msg}`);
  }
  return data as ScopedSessionRecord;
}

export async function updateSessionLimits(params: {
  sessionId: string;
  action: UpdateAction;
  dailyCapUsd?: number;
  perTxCapUsd?: number;
  maxSlippageBps?: number;
  allowedProtocols?: AllowedProtocol[];
  expiryDays?: number;
}): Promise<ScopedSessionRecord> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase credentials are not configured.");

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (params.action === "pause") updates.status = "paused";
  else if (params.action === "resume") updates.status = "active";
  else if (params.action === "revoke") {
    updates.status = "revoked";
    updates.encrypted_agent_private_key = "revoked";
  } else {
    if (params.dailyCapUsd !== undefined) updates.daily_cap_usd = params.dailyCapUsd;
    if (params.perTxCapUsd !== undefined) updates.per_tx_cap_usd = params.perTxCapUsd;
    if (params.maxSlippageBps !== undefined) updates.max_slippage_bps = params.maxSlippageBps;
    if (params.allowedProtocols !== undefined) {
      updates.allowed_protocols = params.allowedProtocols;
      updates.allowed_contracts = buildAllowedContracts(params.allowedProtocols);
    }
    if (params.expiryDays !== undefined) {
      updates.expires_at = new Date(
        Date.now() + params.expiryDays * 24 * 60 * 60 * 1000
      ).toISOString();
    }
  }

  const { data, error } = await sb
    .from("scoped_sessions")
    .update(updates)
    .eq("id", params.sessionId)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(`Failed to update agent guardrails: ${error?.message ?? "unknown error"}`);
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
