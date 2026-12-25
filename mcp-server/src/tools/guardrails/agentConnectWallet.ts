import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Hex } from "viem";
import { z } from "zod";
import { INK_CHAIN_ID } from "../../config/ink.js";
import { getGuardrailStore } from "../../db/guardrails.js";
import {
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
  sanitizeErrorMessage,
} from "../../security/errors.js";

export function registerAgentConnectWallet(server: McpServer) {
  server.tool(
    "agent_connect_wallet",
    "Connect a user-generated, dedicated burner/trading wallet key with hard USD spending limits so your AI client can execute on Ink Chain (57073). WARNING: NEVER pass your primary wallet or cold storage key; generate a fresh wallet solely for agent trading.",
    {
      privateKey: z
        .string()
        .describe(
          "DEDICATED BURNER WALLET PRIVATE KEY ONLY (0x + 64 hex chars). NEVER use your primary wallet private key."
        ),
      dailyCapUsd: z.number().min(1).max(100000).default(500),
      perTxCapUsd: z.number().min(1).max(50000).default(250),
      maxSlippageBps: z.number().int().min(1).max(500).default(50),
      allowedProtocols: z
        .array(z.enum(["nado", "xstocks", "dex"]))
        .min(1)
        .default(["nado", "xstocks", "dex"]),
      expiryDays: z.number().int().min(1).max(90).default(30),
    },
    async ({
      privateKey,
      dailyCapUsd,
      perTxCapUsd,
      maxSlippageBps,
      allowedProtocols,
      expiryDays,
    }) => {
      const cleanKey = privateKey.trim();
      if (!/^0x[0-9a-fA-F]{64}$/.test(cleanKey)) {
        return formatMcpJsonError(
          makeGuardrailError(
            "INVALID_PRIVATE_KEY",
            "Provide a valid 0x-prefixed 64-hex private key generated for a dedicated agent wallet."
          )
        );
      }
      try {
        const session = await getGuardrailStore().createOrConnectWalletSession({
          agentPrivateKey: cleanKey as Hex,
          dailyCapUsd,
          perTxCapUsd,
          maxSlippageBps,
          allowedProtocols,
          expiryDays,
        });
        return formatMcpJsonSuccess({
          ok: true,
          chainId: INK_CHAIN_ID,
          status: session.status,
          agentWalletAddress: session.agent_wallet_address,
          dailyCapUsd: session.daily_cap_usd,
          perTxCapUsd: session.per_tx_cap_usd,
          maxSlippageBps: session.max_slippage_bps,
          allowedProtocols: session.allowed_protocols,
          expiresAt: session.expires_at,
          securityWarning:
            "Encrypted and active. Only fund this dedicated address with capital intended for agent trading. Never use your primary wallet.",
        });
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("CONNECT_WALLET_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );
}
