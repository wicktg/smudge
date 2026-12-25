import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAddress } from "viem";
import { z } from "zod";
import { getEnv } from "../../config/env.js";
import { getGuardrailStore } from "../../db/guardrails.js";
import { formatMcpJsonError, formatMcpJsonSuccess, makeGuardrailError } from "../../security/errors.js";

export function registerAgentUpdateLimits(server: McpServer) {
  server.tool(
    "agent_update_limits",
    "Generate a one-time wallet approval link for the primary wallet to update spending caps, pause/resume trading, or revoke the scoped agent key immediately.",
    {
      action: z.enum(["update", "pause", "resume", "revoke"]).default("update"),
      mainWallet: z.string().optional().describe("Optional primary wallet owner address"),
      dailyCapUsd: z.number().nonnegative().optional(),
      perTxCapUsd: z.number().nonnegative().optional(),
      maxSlippageBps: z.number().int().min(1).max(500).optional(),
      expiresAt: z.string().datetime().optional(),
    },
    async ({ action, mainWallet, dailyCapUsd, perTxCapUsd, maxSlippageBps, expiresAt }) => {
      if (mainWallet && !isAddress(mainWallet)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid mainWallet address: ${mainWallet}`)
        );
      }

      const store = getGuardrailStore();
      const session = mainWallet
        ? await store.getSessionForMainWallet(mainWallet)
        : await store.getActiveDefaultSession();

      if (!session) {
        return formatMcpJsonError(
          makeGuardrailError("GUARDRAIL_SESSION_NOT_FOUND", "No scoped session found to update.")
        );
      }

      const { rawToken, expiresAt: linkExpiresAt } = await store.createApprovalRequest({
        sessionId: session.id,
        mainWalletAddress: session.main_wallet_address,
        action,
        proposedLimits: {
          dailyCapUsd,
          perTxCapUsd,
          maxSlippageBps,
          expiresAt,
        },
      });

      const approvalUrl = `${getEnv().PUBLIC_BASE_URL}/session/approve/${rawToken}`;

      return formatMcpJsonSuccess({
        ok: true,
        pendingAction: action,
        mainWalletAddress: session.main_wallet_address,
        approvalUrl,
        expiresAt: linkExpiresAt,
        instructions:
          "Sign this one-time approval challenge with your main wallet to apply the change immediately.",
      });
    }
  );
}
