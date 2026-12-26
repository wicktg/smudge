import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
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

const mcpScopeStorage = new AsyncLocalStorage<string | null>();

export function deriveMcpScopeId(rawToken: string | null | undefined): string | null {
  const trimmed = rawToken?.trim();
  if (!trimmed) return null;
  const hash = createHash("sha256").update(trimmed).digest("hex").slice(0, 32);
  return `scope:${hash}`;
}

export function extractMcpScopeFromNodeReq(req: {
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
}): string | null {
  const rawHeader = req.headers["x-smudge-key"];
  const headerStr = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (headerStr?.trim()) return deriveMcpScopeId(headerStr);
  const q = req.query ?? {};
  const qKey = q.k ?? q.key ?? q.session ?? q.u;
  const qStr = typeof qKey === "string" ? qKey : Array.isArray(qKey) ? String(qKey[0] ?? "") : "";
  if (qStr.trim()) return deriveMcpScopeId(qStr);
  return null;
}

export function runWithMcpScope<T>(scopeId: string | null, fn: () => Promise<T>): Promise<T> {
  return mcpScopeStorage.run(scopeId, fn);
}

export function getCurrentMcpScope(): string | null {
  return mcpScopeStorage.getStore() ?? null;
}

export interface GuardrailStore {
  getSessionForMainWallet(mainWallet: string): Promise<ScopedSessionRecord | null>;
  getActiveDefaultSession(): Promise<ScopedSessionRecord | null>;
  getLatestManageableSession(): Promise<ScopedSessionRecord | null>;
  reserveSpend(params: {
    sessionId: string;
    targetContract: string;
    protocol: AllowedProtocol;
    usdAmount: number;
    slippageBps: number | null;
  }): Promise<ReserveSpendResult>;
  refundSpend(sessionId: string, usdAmount: number): Promise<void>;
  createOrConnectWalletSession(params: {
    agentPrivateKey: `0x${string}`;
    dailyCapUsd: number;
    perTxCapUsd: number;
    maxSlippageBps: number;
    allowedProtocols: AllowedProtocol[];
    expiryDays: number;
  }): Promise<ScopedSessionRecord>;
  updateSessionLimitsDirect(params: {
    sessionId: string;
    action: "update" | "pause" | "resume" | "revoke";
    dailyCapUsd?: number;
    perTxCapUsd?: number;
    maxSlippageBps?: number;
    allowedProtocols?: AllowedProtocol[];
    expiryDays?: number;
  }): Promise<ScopedSessionRecord>;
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
    const scopeId = getCurrentMcpScope();
    for (const session of this.sessions.values()) {
      const ownerMatches = scopeId
        ? session.main_wallet_address === scopeId
        : !session.main_wallet_address.startsWith("scope:");
      if (!ownerMatches) continue;
      if (
        session.main_wallet_address.toLowerCase() === target ||
        session.agent_wallet_address.toLowerCase() === target
      ) {
        return { ...session };
      }
    }
    return null;
  }

  async getActiveDefaultSession(): Promise<ScopedSessionRecord | null> {
    const scopeId = getCurrentMcpScope();
    if (scopeId) {
      let best: ScopedSessionRecord | null = null;
      for (const session of this.sessions.values()) {
        if (session.status === "active" && session.main_wallet_address === scopeId) {
          if (!best || session.updated_at > best.updated_at) best = session;
        }
      }
      return best ? { ...best } : null;
    }

    const unscopedActive: ScopedSessionRecord[] = [];
    for (const session of this.sessions.values()) {
      if (session.status === "active" && !session.main_wallet_address.startsWith("scope:")) {
        unscopedActive.push(session);
      }
    }
    if (unscopedActive.length === 1 && unscopedActive[0]) {
      return { ...unscopedActive[0] };
    }
    if (unscopedActive.length > 1) {
      throw new Error(
        "Multiple active unscoped wallets exist on the shared endpoint. Pass walletAddress explicitly or use your private ?k= connector URL."
      );
    }
    const first = Array.from(this.sessions.values()).find(
      (s) => !s.main_wallet_address.startsWith("scope:")
    );
    return first ? { ...first } : null;
  }

  async getLatestManageableSession(): Promise<ScopedSessionRecord | null> {
    const scopeId = getCurrentMcpScope();
    if (scopeId) {
      let best: ScopedSessionRecord | null = null;
      for (const session of this.sessions.values()) {
        if (
          (session.status === "active" || session.status === "paused") &&
          session.main_wallet_address === scopeId
        ) {
          if (!best || session.updated_at > best.updated_at) best = session;
        }
      }
      return best ? { ...best } : null;
    }

    const unscoped: ScopedSessionRecord[] = [];
    for (const session of this.sessions.values()) {
      if (
        (session.status === "active" || session.status === "paused") &&
        !session.main_wallet_address.startsWith("scope:")
      ) {
        unscoped.push(session);
      }
    }
    if (unscoped.length === 1 && unscoped[0]) return { ...unscoped[0] };
    if (unscoped.length > 1) {
      throw new Error(
        "Multiple unscoped wallets exist on the shared endpoint. Pass walletAddress explicitly or use your private ?k= connector URL."
      );
    }
    return this.getActiveDefaultSession();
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
        errorCode: "GUARDRAIL_WALLET_NOT_CONNECTED",
        errorMessage: "No dedicated agent wallet connected.",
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

    if (!s.allowed_contracts.some((c) => c.toLowerCase() === params.targetContract.toLowerCase())) {
      return {
        allowed: false,
        errorCode: "GUARDRAIL_CONTRACT_NOT_ALLOWED",
        errorMessage: `Target contract ${params.targetContract} is not in allowlist.`,
        remainingDailyUsd: Math.max(s.daily_cap_usd - s.daily_spent_usd, 0),
      };
    }

    if (!s.allowed_protocols.some((p) => p.toLowerCase() === params.protocol.toLowerCase())) {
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

  async createOrConnectWalletSession(params: {
    agentPrivateKey: `0x${string}`;
    dailyCapUsd: number;
    perTxCapUsd: number;
    maxSlippageBps: number;
    allowedProtocols: AllowedProtocol[];
    expiryDays: number;
  }): Promise<ScopedSessionRecord> {
    const account = privateKeyToAccount(params.agentPrivateKey);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const resetIso = new Date(now + 86_400_000).toISOString();
    const expiryIso = new Date(now + params.expiryDays * 86_400_000).toISOString();
    const scopeId = getCurrentMcpScope();
    const ownerScope = scopeId ?? account.address;

    if (scopeId) {
      for (const s of this.sessions.values()) {
        if (
          s.status === "active" &&
          s.main_wallet_address === scopeId &&
          s.agent_wallet_address.toLowerCase() !== account.address.toLowerCase()
        ) {
          s.status = "paused";
          s.updated_at = nowIso;
        }
      }
    }

    const allowedContracts: string[] = [];
    if (params.allowedProtocols.includes("dex")) allowedContracts.push(APPROVED_INK_CONTRACTS.DEX_ROUTER);
    if (params.allowedProtocols.includes("nado")) allowedContracts.push(APPROVED_INK_CONTRACTS.NADO_ENDPOINT);
    if (params.allowedProtocols.includes("xstocks")) allowedContracts.push(APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER);

    const existing = Array.from(this.sessions.values()).find(
      (s) => s.agent_wallet_address.toLowerCase() === account.address.toLowerCase()
    );
    const id = existing?.id ?? randomUUID();
    const record: ScopedSessionRecord = {
      id,
      main_wallet_address: ownerScope,
      agent_wallet_address: account.address,
      encrypted_agent_private_key: encryptPrivateKey(params.agentPrivateKey),
      status: "active",
      daily_cap_usd: params.dailyCapUsd,
      per_tx_cap_usd: params.perTxCapUsd,
      daily_spent_usd: 0,
      spend_window_reset_at: resetIso,
      max_slippage_bps: params.maxSlippageBps,
      allowed_contracts: allowedContracts,
      allowed_protocols: params.allowedProtocols,
      expires_at: expiryIso,
      created_at: existing?.created_at ?? nowIso,
      updated_at: nowIso,
    };
    this.sessions.set(id, record);
    return { ...record };
  }

  async updateSessionLimitsDirect(params: {
    sessionId: string;
    action: "update" | "pause" | "resume" | "revoke";
    dailyCapUsd?: number;
    perTxCapUsd?: number;
    maxSlippageBps?: number;
    allowedProtocols?: AllowedProtocol[];
    expiryDays?: number;
  }): Promise<ScopedSessionRecord> {
    const s = this.sessions.get(params.sessionId);
    if (!s) throw new Error("Session not found.");
    if (params.action === "pause") s.status = "paused";
    else if (params.action === "resume") s.status = "active";
    else if (params.action === "revoke") {
      s.status = "revoked";
      s.encrypted_agent_private_key = "revoked";
    } else {
      if (params.dailyCapUsd !== undefined) s.daily_cap_usd = params.dailyCapUsd;
      if (params.perTxCapUsd !== undefined) s.per_tx_cap_usd = params.perTxCapUsd;
      if (params.maxSlippageBps !== undefined) s.max_slippage_bps = params.maxSlippageBps;
      if (params.allowedProtocols !== undefined) s.allowed_protocols = params.allowedProtocols;
      if (params.expiryDays !== undefined) {
        s.expires_at = new Date(Date.now() + params.expiryDays * 86_400_000).toISOString();
      }
    }
    s.updated_at = new Date().toISOString();
    return { ...s };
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
    req.used_at = new Date().toISOString();
    const session = req.session_id ? this.sessions.get(req.session_id) : undefined;
    if (!session) return { ok: false, reason: "Target session not found." };
    if (req.main_wallet_address.toLowerCase() !== signerAddress.toLowerCase()) {
      return { ok: false, reason: "Signer mismatch." };
    }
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
    const scopeId = getCurrentMcpScope();
    let query = sb
      .from("scoped_sessions")
      .select("*")
      .ilike("agent_wallet_address", mainWallet);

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

  async getActiveDefaultSession(): Promise<ScopedSessionRecord | null> {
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
        "Multiple active unscoped wallets exist on the shared endpoint. Pass walletAddress explicitly or use your private ?k= connector URL."
      );
    }
    return data[0] as ScopedSessionRecord;
  }

  async getLatestManageableSession(): Promise<ScopedSessionRecord | null> {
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
        "Multiple unscoped wallets exist on the shared endpoint. Pass walletAddress explicitly or use your private ?k= connector URL."
      );
    }
    return data[0] as ScopedSessionRecord;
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

  async createOrConnectWalletSession(params: {
    agentPrivateKey: `0x${string}`;
    dailyCapUsd: number;
    perTxCapUsd: number;
    maxSlippageBps: number;
    allowedProtocols: AllowedProtocol[];
    expiryDays: number;
  }): Promise<ScopedSessionRecord> {
    const sb = getSupabaseClient();
    if (!sb) throw new Error("Supabase not configured");
    const account = privateKeyToAccount(params.agentPrivateKey);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const allowedContracts: string[] = [];
    if (params.allowedProtocols.includes("dex")) allowedContracts.push(APPROVED_INK_CONTRACTS.DEX_ROUTER);
    if (params.allowedProtocols.includes("nado")) allowedContracts.push(APPROVED_INK_CONTRACTS.NADO_ENDPOINT);
    if (params.allowedProtocols.includes("xstocks")) allowedContracts.push(APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER);

    const scopeId = getCurrentMcpScope();
    const ownerScope = scopeId ?? account.address;

    if (scopeId) {
      await sb
        .from("scoped_sessions")
        .update({ status: "paused", updated_at: nowIso })
        .eq("status", "active")
        .eq("main_wallet_address", scopeId)
        .neq("agent_wallet_address", account.address);
    }

    const { data, error } = await sb
      .from("scoped_sessions")
      .upsert(
        {
          main_wallet_address: ownerScope,
          agent_wallet_address: account.address,
          encrypted_agent_private_key: encryptPrivateKey(params.agentPrivateKey),
          status: "active",
          daily_cap_usd: params.dailyCapUsd,
          per_tx_cap_usd: params.perTxCapUsd,
          max_slippage_bps: params.maxSlippageBps,
          allowed_contracts: allowedContracts,
          allowed_protocols: params.allowedProtocols,
          expires_at: new Date(now + params.expiryDays * 86_400_000).toISOString(),
          updated_at: nowIso,
        },
        { onConflict: "agent_wallet_address" }
      )
      .select("*")
      .single();

    if (error || !data) throw new Error(`Failed to store dedicated wallet: ${error?.message}`);
    return data as ScopedSessionRecord;
  }

  async updateSessionLimitsDirect(params: {
    sessionId: string;
    action: "update" | "pause" | "resume" | "revoke";
    dailyCapUsd?: number;
    perTxCapUsd?: number;
    maxSlippageBps?: number;
    allowedProtocols?: AllowedProtocol[];
    expiryDays?: number;
  }): Promise<ScopedSessionRecord> {
    const sb = getSupabaseClient();
    if (!sb) throw new Error("Supabase not configured");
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
      if (params.allowedProtocols !== undefined) updates.allowed_protocols = params.allowedProtocols;
      if (params.expiryDays !== undefined) {
        updates.expires_at = new Date(Date.now() + params.expiryDays * 86_400_000).toISOString();
      }
    }
    const { data, error } = await sb
      .from("scoped_sessions")
      .update(updates)
      .eq("id", params.sessionId)
      .select("*")
      .single();
    if (error || !data) throw new Error(`Failed to update limits: ${error?.message}`);
    return data as ScopedSessionRecord;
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
    _rawToken: string,
    _signerAddress: string
  ): Promise<{ ok: boolean; reason?: string; session?: ScopedSessionRecord }> {
    return { ok: false, reason: "Direct MCP limit management enabled via agent_update_limits." };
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
