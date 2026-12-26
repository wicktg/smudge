import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAddress } from "viem";
import { z } from "zod";
import { INK_CHAIN_ID } from "../../config/ink.js";
import { getGuardrailStore } from "../../db/guardrails.js";
import { formatMcpJsonError, formatMcpJsonSuccess, makeGuardrailError } from "../../security/errors.js";

export function registerAgentGetStatus(server: McpServer) {
  server.tool(
    "agent_get_status",
    "Inspect the active scoped agent key's remaining daily USD spend cap, per-transaction limit, allowlisted contracts, and expiry timestamp.",
    {
      walletAddress: z
        .string()
        .optional()
        .describe("Optional connected agent wallet address lookup"),
      mainWallet: z
        .string()
        .optional()
        .describe("Optional wallet address lookup (alias)"),
    },
    async ({ walletAddress, mainWallet }) => {
      const lookupAddress = walletAddress ?? mainWallet;
      if (lookupAddress && !isAddress(lookupAddress)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid wallet address: ${lookupAddress}`)
        );
      }

      const store = getGuardrailStore();
      const session = lookupAddress
        ? await store.getSessionForMainWallet(lookupAddress)
        : await store.getLatestManageableSession();

      if (!session) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SESSION_NOT_FOUND",
            "No scoped session exists for this wallet."
          )
        );
      }

      const remainingDailyUsd = Math.max(session.daily_cap_usd - session.daily_spent_usd, 0);

      return formatMcpJsonSuccess({
        chainId: INK_CHAIN_ID,
        sessionId: session.id,
        status: session.status,
        mainWalletAddress: session.main_wallet_address,
        agentWalletAddress: session.agent_wallet_address,
        dailyCapUsd: session.daily_cap_usd,
        dailySpentUsd: session.daily_spent_usd,
        remainingDailyUsd,
        perTxCapUsd: session.per_tx_cap_usd,
        maxSlippageBps: session.max_slippage_bps,
        allowedProtocols: session.allowed_protocols,
        allowedContracts: session.allowed_contracts,
        spendWindowResetAt: session.spend_window_reset_at,
        expiresAt: session.expires_at,
      });
    }
  );
}
