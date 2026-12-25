import { randomUUID } from "node:crypto";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { APPROVED_INK_CONTRACTS } from "../config/ink.js";
import { encryptPrivateKey, generateOneTimeToken, hashApprovalToken } from "../security/crypto.js";
import type {
  AllowedProtocol,
  ApprovalAction,
  ApprovalRequestRecord,
  ExecutionDecision,
  ReserveSpendResult,
  ScopedSessionRecord,
} from "../types/domain.js";
import { getSupabaseClient } from "./supabase.js";

export interface GuardrailStore {
  getSessionForMainWallet(mainWallet: string): Promise<ScopedSessionRecord | null>;
  getActiveDefaultSession(): Promise<ScopedSessionRecord | null>;
  reserveSpend(params: {
    sessionId: string;
    targetContract: string;
    protocol: AllowedProtocol;
    usdAmount: number;
    slippageBps: number | null;
  }): Promise<ReserveSpendResult>;
  refundSpend(sessionId: string, usdAmount: number): Promise<void>;
  createApprovalRequest(params: {
    sessionId: string | null;
    mainWalletAddress: string;
    action: ApprovalAction;
    proposedLimits: ApprovalRequestRecord["proposed_limits"];
  }): Promise<{ rawToken: string; expiresAt: string }>;
  consumeApprovalRequest(
    rawToken: string,
    signerAddress: string
  ): Promise<{ ok: boolean; reason?: string; session?: ScopedSessionRecord }>;
  logAuditEvent(entry: {
    sessionId: string | null;
    toolName: string;
    targetContract?: string;
    usdAmount?: number;
    slippageBps?: number;
    decision: ExecutionDecision;
    blockReason?: string;
    txHash?: string;
  }): Promise<void>;
}

// Local in-memory store mirroring Supabase RPC semantics for offline / VS Code testing
export class InMemoryGuardrailStore implements GuardrailStore {
  private sessions = new Map<string, ScopedSessionRecord>();
  private approvals = new Map<string, ApprovalRequestRecord>();
  public auditLogs: Array<Record<string, unknown>> = [];

  constructor(seedDemoSession = true) {
    if (seedDemoSession) {
      const demoPriv = generatePrivateKey();
      const demoAgent = privateKeyToAccount(demoPriv);
      const now = new Date();
      const reset = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const expiry = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const demoId = randomUUID();

      this.sessions.set(demoId, {
        id: demoId,
        main_wallet_address: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
        agent_wallet_address: demoAgent.address,
        encrypted_agent_private_key: encryptPrivateKey(demoPriv),
        status: "active",
        daily_cap_usd: 500,
        per_tx_cap_usd: 250,
        daily_spent_usd: 0,
        spend_window_reset_at: reset.toISOString(),
        max_slippage_bps: 50,
        allowed_contracts: [
          APPROVED_INK_CONTRACTS.DEX_ROUTER,
          APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
          APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER,
        ],
        allowed_protocols: ["dex", "nado", "xstocks"],
        expires_at: expiry.toISOString(),
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      });
    }
  }

  seedCustomSession(session: ScopedSessionRecord): void {
    this.sessions.set(session.id, session);
  }

  async getSessionForMainWallet(mainWallet: string): Promise<ScopedSessionRecord | null> {
    const target = mainWallet.toLowerCase();
    for (const session of this.sessions.values()) {
      if (session.main_wallet_address.toLowerCase() === target) {
        return { ...session };
      }
    }
    return null;
  }

  async getActiveDefaultSession(): Promise<ScopedSessionRecord | null> {
    for (const session of this.sessions.values()) {
      if (session.status === "active") return { ...session };
    }
    const first = this.sessions.values().next().value;
    return first ? { ...first } : null;
  }

  async reserveSpend(params: {
    sessionId: string;
    targetContract: string;
    protocol: AllowedProtocol;
    usdAmount: number;
    slippageBps: number | null;
  }): Promise<ReserveSpendResult> {
    const s = this.sessions.get(params.sessionId);
    if (!s) {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_SESSION_NOT_FOUND",
        errorMessage: "No scoped session exists for this account.",
        remainingDailyUsd: 0,
      };
    }

    if (s.status !== "active") {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_SESSION_INACTIVE",
        errorMessage: `Session is currently ${s.status}.`,
        remainingDailyUsd: 0,
      };
    }

    const nowMs = Date.now();
    if (nowMs >= Date.parse(s.expires_at)) {
      s.status = "expired";
      s.updated_at = new Date().toISOString();
      return {
        allowed: false,
        errorCode: "GUARDRAIL_SESSION_EXPIRED",
        errorMessage: "Scoped agent key has expired.",
        remainingDailyUsd: 0,
      };
    }

    const contractAllowed = s.allowed_contracts.some(
      (c) => c.toLowerCase() === params.targetContract.toLowerCase()
    );
    if (!contractAllowed) {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_CONTRACT_NOT_ALLOWED",
        errorMessage: `Target contract ${params.targetContract} is not in allowlist.`,
        remainingDailyUsd: Math.max(s.daily_cap_usd - s.daily_spent_usd, 0),
      };
    }

    const protocolAllowed = s.allowed_protocols.some(
      (p) => p.toLowerCase() === params.protocol.toLowerCase()
    );
    if (!protocolAllowed) {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_PROTOCOL_NOT_ALLOWED",
        errorMessage: `Protocol ${params.protocol} is not enabled for this key.`,
        remainingDailyUsd: Math.max(s.daily_cap_usd - s.daily_spent_usd, 0),
      };
    }

    if (params.slippageBps !== null && params.slippageBps > s.max_slippage_bps) {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_SLIPPAGE_EXCEEDED",
        errorMessage: `Requested slippage ${params.slippageBps} bps exceeds max ${s.max_slippage_bps} bps.`,
        remainingDailyUsd: Math.max(s.daily_cap_usd - s.daily_spent_usd, 0),
      };
    }

    if (params.usdAmount > s.per_tx_cap_usd) {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_PER_TX_CAP_EXCEEDED",
        errorMessage: `Amount $${params.usdAmount} exceeds per-transaction cap of $${s.per_tx_cap_usd}.`,
        remainingDailyUsd: Math.max(s.daily_cap_usd - s.daily_spent_usd, 0),
      };
    }

    if (nowMs >= Date.parse(s.spend_window_reset_at)) {
      s.daily_spent_usd = 0;
      s.spend_window_reset_at = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
    }

    if (s.daily_spent_usd + params.usdAmount > s.daily_cap_usd) {
      const remaining = Math.max(s.daily_cap_usd - s.daily_spent_usd, 0);
      return {
        allowed: false,
        errorCode: "GUARDRAIL_DAILY_CAP_EXCEEDED",
        errorMessage: `Daily limit exceeded. Remaining headroom: $${remaining.toFixed(2)}.`,
        remainingDailyUsd: remaining,
      };
    }

    s.daily_spent_usd += params.usdAmount;
    s.updated_at = new Date().toISOString();
    return {
      allowed: true,
      errorCode: null,
      errorMessage: null,
      remainingDailyUsd: s.daily_cap_usd - s.daily_spent_usd,
    };
  }

  async refundSpend(sessionId: string, usdAmount: number): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.daily_spent_usd = Math.max(s.daily_spent_usd - usdAmount, 0);
      s.updated_at = new Date().toISOString();
    }
  }

  async createApprovalRequest(params: {
    sessionId: string | null;
    mainWalletAddress: string;
    action: ApprovalAction;
    proposedLimits: ApprovalRequestRecord["proposed_limits"];
  }): Promise<{ rawToken: string; expiresAt: string }> {
    const rawToken = generateOneTimeToken();
    const tokenHash = hashApprovalToken(rawToken);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    this.approvals.set(tokenHash, {
      id: randomUUID(),
      session_id: params.sessionId,
      main_wallet_address: params.mainWalletAddress,
      token_hash: tokenHash,
      action: params.action,
      proposed_limits: params.proposedLimits,
      expires_at: expiresAt,
      used_at: null,
      created_at: new Date().toISOString(),
    });

    return { rawToken, expiresAt };
  }

  async consumeApprovalRequest(
    rawToken: string,
    signerAddress: string
  ): Promise<{ ok: boolean; reason?: string; session?: ScopedSessionRecord }> {
    const tokenHash = hashApprovalToken(rawToken);
    const req = this.approvals.get(tokenHash);
    if (!req) return { ok: false, reason: "Approval token not found." };
    if (req.used_at) return { ok: false, reason: "Approval token already used." };
    if (Date.now() > Date.parse(req.expires_at)) return { ok: false, reason: "Approval token expired." };
    if (req.main_wallet_address.toLowerCase() !== signerAddress.toLowerCase()) {
      return { ok: false, reason: "Signer address does not match session owner." };
    }

    req.used_at = new Date().toISOString();
    const session = req.session_id ? this.sessions.get(req.session_id) : undefined;
    if (!session) return { ok: false, reason: "Target session not found." };

    if (req.action === "pause") session.status = "paused";
    else if (req.action === "resume") session.status = "active";
    else if (req.action === "revoke") session.status = "revoked";
    else if (req.action === "update") {
      if (req.proposed_limits.dailyCapUsd !== undefined) {
        session.daily_cap_usd = req.proposed_limits.dailyCapUsd;
      }
      if (req.proposed_limits.perTxCapUsd !== undefined) {
        session.per_tx_cap_usd = req.proposed_limits.perTxCapUsd;
      }
      if (req.proposed_limits.maxSlippageBps !== undefined) {
        session.max_slippage_bps = req.proposed_limits.maxSlippageBps;
      }
      if (req.proposed_limits.allowedContracts !== undefined) {
        session.allowed_contracts = req.proposed_limits.allowedContracts;
      }
      if (req.proposed_limits.allowedProtocols !== undefined) {
        session.allowed_protocols = req.proposed_limits.allowedProtocols;
      }
      if (req.proposed_limits.expiresAt !== undefined) {
        session.expires_at = req.proposed_limits.expiresAt;
      }
    }

    session.updated_at = new Date().toISOString();
    return { ok: true, session: { ...session } };
  }

  async logAuditEvent(entry: {
    sessionId: string | null;
    toolName: string;
    targetContract?: string;
    usdAmount?: number;
    slippageBps?: number;
    decision: ExecutionDecision;
    blockReason?: string;
    txHash?: string;
  }): Promise<void> {
    this.auditLogs.push({ ...entry, createdAt: new Date().toISOString() });
  }
}

export class SupabaseGuardrailStore implements GuardrailStore {
  async getSessionForMainWallet(mainWallet: string): Promise<ScopedSessionRecord | null> {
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

  async getActiveDefaultSession(): Promise<ScopedSessionRecord | null> {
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

  async reserveSpend(params: {
    sessionId: string;
    targetContract: string;
    protocol: AllowedProtocol;
    usdAmount: number;
    slippageBps: number | null;
  }): Promise<ReserveSpendResult> {
    const sb = getSupabaseClient();
    if (!sb) throw new Error("Supabase not configured");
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
      errorCode: row?.error_code ?? null,
      errorMessage: row?.error_message ?? null,
      remainingDailyUsd: Number(row?.remaining_daily_usd ?? 0),
    };
  }

  async refundSpend(sessionId: string, usdAmount: number): Promise<void> {
    const sb = getSupabaseClient();
    if (!sb) return;
    await sb.rpc("refund_daily_spend", {
      p_session_id: sessionId,
      p_usd_amount: usdAmount,
    });
  }

  async createApprovalRequest(params: {
    sessionId: string | null;
    mainWalletAddress: string;
    action: ApprovalAction;
    proposedLimits: ApprovalRequestRecord["proposed_limits"];
  }): Promise<{ rawToken: string; expiresAt: string }> {
    const sb = getSupabaseClient();
    if (!sb) throw new Error("Supabase not configured");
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
    if (error) throw new Error(`Supabase approval insert failed: ${error.message}`);
    return { rawToken, expiresAt };
  }

  async consumeApprovalRequest(
    rawToken: string,
    signerAddress: string
  ): Promise<{ ok: boolean; reason?: string; session?: ScopedSessionRecord }> {
    const sb = getSupabaseClient();
    if (!sb) return { ok: false, reason: "Supabase not configured" };
    const tokenHash = hashApprovalToken(rawToken);

    const { data: req, error } = await sb
      .from("approval_requests")
      .select("*")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (error || !req) return { ok: false, reason: "Approval token not found." };
    const approval = req as ApprovalRequestRecord;
    if (approval.used_at) return { ok: false, reason: "Approval token already used." };
    if (Date.now() > Date.parse(approval.expires_at)) return { ok: false, reason: "Approval token expired." };
    if (approval.main_wallet_address.toLowerCase() !== signerAddress.toLowerCase()) {
      return { ok: false, reason: "Signer address does not match session owner." };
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
      if (approval.proposed_limits.allowedContracts !== undefined) {
        updates.allowed_contracts = approval.proposed_limits.allowedContracts;
      }
      if (approval.proposed_limits.allowedProtocols !== undefined) {
        updates.allowed_protocols = approval.proposed_limits.allowedProtocols;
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
      return { ok: false, reason: "Failed to update scoped session." };
    }
    return { ok: true, session: updated as ScopedSessionRecord };
  }

  async logAuditEvent(entry: {
    sessionId: string | null;
    toolName: string;
    targetContract?: string;
    usdAmount?: number;
    slippageBps?: number;
    decision: ExecutionDecision;
    blockReason?: string;
    txHash?: string;
  }): Promise<void> {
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
}

let activeStore: GuardrailStore | null = null;

export function getGuardrailStore(): GuardrailStore {
  if (!activeStore) {
    activeStore = getSupabaseClient()
      ? new SupabaseGuardrailStore()
      : new InMemoryGuardrailStore(true);
  }
  return activeStore;
}

export function setGuardrailStoreForTesting(store: GuardrailStore | null): void {
  activeStore = store;
}
