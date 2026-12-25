import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAddress, isHex, type Address, type Hex } from "viem";
import { z } from "zod";
import { INK_CHAIN_ID } from "./config";
import { sanitizeErrorMessage } from "./crypto";
import { executeInkSwap, fetchInkTxStatus, fetchInkWalletBalances } from "./ink";
import { executeNadoOrder, fetchInkPositions, fetchNadoMarkets } from "./nado";
import {
  createApprovalRequest,
  getActiveDefaultSession,
  getSessionForMainWallet,
  getSupabaseClient,
} from "./supabase";
import {
  assertNoPrivateKeyFields,
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
} from "./validator";

export function createSmudgeMcpServer(baseUrl: string): McpServer {
  const server = new McpServer({
    name: "smudge-mcp",
    version: "1.0.0",
  });

  // 1. ink_get_balances
  server.tool(
    "ink_get_balances",
    "Fetch ETH, USDG, and ERC-20 balances on Ink Chain (57073) for the main or scoped agent wallet.",
    {
      wallet: z.enum(["main", "agent"]).default("agent"),
      address: z.string().optional().describe("Optional explicit 0x Ink wallet address"),
    },
    async ({ wallet, address }) => {
      try {
        let targetAddress = address;
        if (!targetAddress) {
          const session = await getActiveDefaultSession();
          if (!session) {
            return formatMcpJsonError(
              makeGuardrailError(
                "GUARDRAIL_SESSION_NOT_FOUND",
                `No active scoped session found. Create one at ${baseUrl}/session or pass an explicit 0x address.`,
                { setupUrl: `${baseUrl}/session` }
              )
            );
          }
          targetAddress =
            wallet === "main" ? session.main_wallet_address : session.agent_wallet_address;
        }
        if (!isAddress(targetAddress)) {
          return formatMcpJsonError(
            makeGuardrailError("INVALID_ADDRESS", `Invalid EVM address: ${targetAddress}`)
          );
        }
        const data = await fetchInkWalletBalances(targetAddress as Address);
        return formatMcpJsonSuccess(data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("INK_RPC_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 2. nado_get_markets
  server.tool(
    "nado_get_markets",
    "Return real-time oracle mark prices, bid/ask quotes, funding rates, and open interest from Nado Gateway on Ink Chain (57073).",
    {
      symbols: z
        .array(z.string())
        .optional()
        .describe("Optional list of symbols, e.g. ['ETH-PERP', 'BTC-PERP', 'wSPYx']"),
    },
    async ({ symbols }) => {
      try {
        const data = await fetchNadoMarkets(symbols);
        return formatMcpJsonSuccess(data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("NADO_API_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 3. ink_get_positions
  server.tool(
    "ink_get_positions",
    "Inspect open perpetual and spot positions, entry prices, unrealized PnL, and subaccount state on Nado / Ink Chain (57073).",
    {
      wallet: z.enum(["main", "agent"]).default("agent"),
      address: z.string().optional().describe("Optional explicit 0x wallet address"),
    },
    async ({ wallet, address }) => {
      try {
        let target = address;
        if (!target) {
          const session = await getActiveDefaultSession();
          if (!session) {
            return formatMcpJsonError(
              makeGuardrailError(
                "GUARDRAIL_SESSION_NOT_FOUND",
                `No active scoped session found. Create one at ${baseUrl}/session or pass an explicit 0x address.`,
                { setupUrl: `${baseUrl}/session` }
              )
            );
          }
          target = wallet === "main" ? session.main_wallet_address : session.agent_wallet_address;
        }
        if (!isAddress(target)) {
          return formatMcpJsonError(
            makeGuardrailError("INVALID_ADDRESS", `Invalid EVM address: ${target}`)
          );
        }
        const data = await fetchInkPositions(target);
        return formatMcpJsonSuccess(data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("NADO_API_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 4. tx_status
  server.tool(
    "tx_status",
    "Check on-chain transaction receipt, gas used, finality, and Ink Explorer URL on Ink Chain (57073).",
    {
      txHash: z.string().describe("0x-prefixed 32-byte transaction hash"),
    },
    async ({ txHash }) => {
      if (!isHex(txHash) || txHash.length !== 66) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_TX_HASH", `Invalid transaction hash: ${txHash}`)
        );
      }
      const data = await fetchInkTxStatus(txHash as Hex);
      return formatMcpJsonSuccess(data);
    }
  );

  // 5. agent_get_status
  server.tool(
    "agent_get_status",
    "Inspect the active scoped agent key remaining daily USD cap, allowlisted contracts, and expiry.",
    {
      mainWallet: z.string().optional().describe("Optional primary wallet owner address"),
    },
    async ({ mainWallet }) => {
      if (!getSupabaseClient()) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
            "Supabase credentials are not configured on this deployment."
          )
        );
      }
      if (mainWallet && !isAddress(mainWallet)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid mainWallet address: ${mainWallet}`)
        );
      }
      const session = mainWallet
        ? await getSessionForMainWallet(mainWallet)
        : await getActiveDefaultSession();

      if (!session) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SESSION_NOT_FOUND",
            `No scoped session found. Create one in your browser at ${baseUrl}/session`,
            { setupUrl: `${baseUrl}/session` }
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
        manageUrl: `${baseUrl}/session`,
      });
    }
  );

  // 6. agent_update_limits
  server.tool(
    "agent_update_limits",
    "Generate a one-time wallet approval link to update caps, pause/resume trading, or revoke the scoped agent key immediately.",
    {
      action: z.enum(["update", "pause", "resume", "revoke"]).default("update"),
      mainWallet: z.string().optional(),
      dailyCapUsd: z.number().nonnegative().optional(),
      perTxCapUsd: z.number().nonnegative().optional(),
      maxSlippageBps: z.number().int().min(1).max(500).optional(),
      expiresAt: z.string().datetime().optional(),
    },
    async ({ action, mainWallet, dailyCapUsd, perTxCapUsd, maxSlippageBps, expiresAt }) => {
      if (!getSupabaseClient()) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
            "Supabase credentials are not configured on this deployment."
          )
        );
      }
      if (mainWallet && !isAddress(mainWallet)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid mainWallet address: ${mainWallet}`)
        );
      }

      const session = mainWallet
        ? await getSessionForMainWallet(mainWallet)
        : await getActiveDefaultSession();

      if (!session) {
        return formatMcpJsonSuccess({
          ok: true,
          action: "setup_required",
          setupUrl: `${baseUrl}/session`,
          instructions:
            "No scoped agent session exists yet. Open setupUrl in your browser, connect your main wallet, set your caps, and sign once to provision your agent key.",
        });
      }

      const { rawToken, expiresAt: linkExpiresAt } = await createApprovalRequest({
        sessionId: session.id,
        mainWalletAddress: session.main_wallet_address,
        action,
        proposedLimits: { dailyCapUsd, perTxCapUsd, maxSlippageBps, expiresAt },
      });

      return formatMcpJsonSuccess({
        ok: true,
        pendingAction: action,
        mainWalletAddress: session.main_wallet_address,
        approvalUrl: `${baseUrl}/session/approve/${rawToken}`,
        expiresAt: linkExpiresAt,
        instructions:
          "Open approvalUrl in your browser and sign the EIP-191 prompt with your main wallet.",
      });
    }
  );

  // 7. execute_swap
  server.tool(
    "execute_swap",
    "Execute a token swap through approved Ink Chain (57073) DEX or xStocks routes within daily spend caps and slippage tolerances.",
    {
      tokenIn: z.string().min(1),
      tokenOut: z.string().min(1),
      amountIn: z.number().positive(),
      maxSlippageBps: z.number().int().min(1).max(500).default(50),
      targetContract: z.string().optional(),
      mainWallet: z.string().optional(),
    },
    async (args) => {
      const keyLeakErr = assertNoPrivateKeyFields(args as unknown as Record<string, unknown>);
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);
      try {
        const res = await executeInkSwap({ ...args, baseUrl });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("EXECUTION_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 8. nado_place_order
  server.tool(
    "nado_place_order",
    "Open or close a market or limit order on Nado on Ink Chain (57073) using the scoped agent key.",
    {
      symbol: z.string().min(1),
      side: z.enum(["buy", "sell"]),
      type: z.enum(["market", "limit"]),
      size: z.number().positive(),
      limitPrice: z.number().positive().optional(),
      targetContract: z.string().optional(),
      mainWallet: z.string().optional(),
    },
    async (args) => {
      const keyLeakErr = assertNoPrivateKeyFields(args as unknown as Record<string, unknown>);
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);
      if (args.type === "limit" && !args.limitPrice) {
        return formatMcpJsonError(
          makeGuardrailError(
            "INVALID_ORDER_PARAMS",
            "limitPrice is required when order type is 'limit'."
          )
        );
      }
      try {
        const res = await executeNadoOrder({ ...args, baseUrl });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("EXECUTION_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  return server;
}
