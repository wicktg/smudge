import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAddress } from "viem";
import { z } from "zod";
import { getGuardrailStore } from "../../db/guardrails.js";
import {
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
  sanitizeErrorMessage,
} from "../../security/errors.js";

export function registerAgentUpdateLimits(server: McpServer) {
  server.tool(
    "agent_update_limits",
    "Update spending caps, pause/resume trading, or revoke/disconnect the dedicated agent wallet immediately (wipes stored key on revoke).",
    {
      action: z.enum(["update", "pause", "resume", "revoke"]).default("update"),
      walletAddress: z.string().optional(),
      dailyCapUsd: z.number().nonnegative().optional(),
      perTxCapUsd: z.number().nonnegative().optional(),
      maxSlippageBps: z.number().int().min(1).max(500).optional(),
      allowedProtocols: z.array(z.enum(["nado", "xstocks", "dex"])).min(1).optional(),
      expiryDays: z.number().int().min(1).max(90).optional(),
    },
    async ({
      action,
      walletAddress,
      dailyCapUsd,
      perTxCapUsd,
      maxSlippageBps,
      allowedProtocols,
      expiryDays,
    }) => {
      if (walletAddress && !isAddress(walletAddress)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid walletAddress: ${walletAddress}`)
        );
      }

      const store = getGuardrailStore();
      const session = walletAddress
        ? await store.getSessionForMainWallet(walletAddress)
        : await store.getLatestManageableSession();

      if (!session) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_WALLET_NOT_CONNECTED",
            "No connected dedicated agent wallet found. Connect one via agent_connect_wallet first."
          )
        );
      }

      try {
        const updated = await store.updateSessionLimitsDirect({
          sessionId: session.id,
          action,
          dailyCapUsd,
          perTxCapUsd,
          maxSlippageBps,
          allowedProtocols,
          expiryDays,
        });

        return formatMcpJsonSuccess({
          ok: true,
          action,
          status: updated.status,
          agentWalletAddress: updated.agent_wallet_address,
          dailyCapUsd: updated.daily_cap_usd,
          perTxCapUsd: updated.per_tx_cap_usd,
          maxSlippageBps: updated.max_slippage_bps,
          allowedProtocols: updated.allowed_protocols,
          expiresAt: updated.expires_at,
          message:
            action === "revoke"
              ? "Dedicated agent key revoked and wiped from storage."
              : `Agent guardrails updated (${updated.status}).`,
        });
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("UPDATE_LIMITS_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );
}
