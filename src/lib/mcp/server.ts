import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAddress, isHex, type Address, type Hex } from "viem";
import { z } from "zod";
import { INK_CHAIN_ID } from "./config";
import { sanitizeErrorMessage } from "./crypto";
import { checkGridCompatibility, deployNadoGrid } from "./grid";
import { executeInkSwap, fetchInkTxStatus, fetchInkWalletBalances } from "./ink";
import { fetchMarketAnalysis } from "./marketAnalysis";
import { cancelNadoProductOrders, executeNadoOrder, fetchInkPositions, fetchNadoMarkets } from "./nado";
import { transferOnInkEvm, withdrawFromNado } from "./transfer";
import {
  connectDedicatedWalletSession,
  getActiveDefaultSession,
  getLatestManageableSession,
  getSessionForWallet,
  getSupabaseClient,
  updateSessionLimits,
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
    "Fetch ETH, USDG, and ERC-20 balances on Ink Chain (57073) for your connected dedicated agent wallet or any explicit 0x address.",
    {
      address: z.string().optional().describe("Optional explicit 0x Ink wallet address"),
    },
    async ({ address }) => {
      try {
        let targetAddress = address;
        if (!targetAddress) {
          const session = await getActiveDefaultSession();
          if (!session) {
            return formatMcpJsonError(
              makeGuardrailError(
                "GUARDRAIL_WALLET_NOT_CONNECTED",
                "No dedicated agent wallet connected yet. Connect a fresh burner wallet via agent_connect_wallet or pass an explicit 0x address."
              )
            );
          }
          targetAddress = session.agent_wallet_address;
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

  // 2b. market_get_analysis
  server.tool(
    "market_get_analysis",
    "Fetch live OHLCV chart candles, technical indicators (EMA 9/21/50, RSI 14, ATR 14, swing range, volume trend), full multi-level L2 orderbook liquidity walls/imbalance, and derivatives fundamentals (24h volume, OI, funding history, premium) for technical and fundamental analysis on any live market.",
    {
      symbol: z
        .string()
        .min(1)
        .describe("Market symbol, e.g. 'ETH-PERP', 'BTC', 'SOL', 'HYPE', 'wSPYx'"),
      interval: z
        .enum(["1m", "5m", "15m", "1h", "4h", "1d"])
        .default("1h")
        .describe("OHLCV candlestick timeframe"),
      candleLimit: z
        .number()
        .int()
        .min(10)
        .max(200)
        .default(48)
        .describe("Number of recent OHLCV candles to return"),
      depthLevels: z
        .number()
        .int()
        .min(5)
        .max(20)
        .default(12)
        .describe("Number of L2 bid/ask levels to return per orderbook"),
    },
    async ({ symbol, interval, candleLimit, depthLevels }) => {
      try {
        const data = await fetchMarketAnalysis({
          symbol,
          interval,
          candleLimit,
          depthLevels,
        });
        return formatMcpJsonSuccess(data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("MARKET_ANALYSIS_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 3. ink_get_positions
  server.tool(
    "ink_get_positions",
    "Inspect open perpetual and spot positions, entry prices, unrealized PnL, and subaccount state on Nado / Ink Chain (57073).",
    {
      address: z.string().optional().describe("Optional explicit 0x wallet address"),
    },
    async ({ address }) => {
      try {
        let target = address;
        if (!target) {
          const session = await getActiveDefaultSession();
          if (!session) {
            return formatMcpJsonError(
              makeGuardrailError(
                "GUARDRAIL_WALLET_NOT_CONNECTED",
                "No dedicated agent wallet connected yet. Connect a fresh burner wallet via agent_connect_wallet or pass an explicit 0x address."
              )
            );
          }
          target = session.agent_wallet_address;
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

  // 5. agent_connect_wallet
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
      if (!getSupabaseClient()) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
            "Supabase credentials are not configured on this deployment."
          )
        );
      }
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
        const session = await connectDedicatedWalletSession({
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
            "Encrypted and active. Only fund this dedicated address with capital intended for autonomous agent trading. Never use your primary wallet.",
        });
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("CONNECT_WALLET_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 6. agent_get_status
  server.tool(
    "agent_get_status",
    "Inspect the connected dedicated agent wallet address, remaining daily USD cap, allowlisted contracts, and expiry.",
    {
      walletAddress: z.string().optional().describe("Optional connected agent wallet address"),
    },
    async ({ walletAddress }) => {
      if (!getSupabaseClient()) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
            "Supabase credentials are not configured on this deployment."
          )
        );
      }
      if (walletAddress && !isAddress(walletAddress)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid walletAddress: ${walletAddress}`)
        );
      }
      const session = walletAddress
        ? await getSessionForWallet(walletAddress)
        : await getLatestManageableSession();

      if (!session) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_WALLET_NOT_CONNECTED",
            "No dedicated agent wallet is currently connected. Generate a fresh wallet yourself (never your primary wallet) and connect it with agent_connect_wallet."
          )
        );
      }

      const remainingDailyUsd = Math.max(session.daily_cap_usd - session.daily_spent_usd, 0);

      return formatMcpJsonSuccess({
        chainId: INK_CHAIN_ID,
        sessionId: session.id,
        status: session.status,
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

  // 7. agent_update_limits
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
      if (!getSupabaseClient()) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_SUPABASE_NOT_CONFIGURED",
            "Supabase credentials are not configured on this deployment."
          )
        );
      }
      if (walletAddress && !isAddress(walletAddress)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid walletAddress: ${walletAddress}`)
        );
      }

      const session = walletAddress
        ? await getSessionForWallet(walletAddress)
        : await getLatestManageableSession();

      if (!session) {
        return formatMcpJsonError(
          makeGuardrailError(
            "GUARDRAIL_WALLET_NOT_CONNECTED",
            "No connected dedicated agent wallet found. Connect one via agent_connect_wallet first."
          )
        );
      }

      try {
        const updated = await updateSessionLimits({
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

  // 8. execute_swap
  server.tool(
    "execute_swap",
    "Execute a token swap through approved Ink Chain (57073) DEX or xStocks routes using your connected dedicated agent wallet within cap and slippage limits.",
    {
      tokenIn: z.string().min(1),
      tokenOut: z.string().min(1),
      amountIn: z.number().positive(),
      maxSlippageBps: z.number().int().min(1).max(500).default(50),
      targetContract: z.string().optional(),
      walletAddress: z.string().optional(),
    },
    async ({ tokenIn, tokenOut, amountIn, maxSlippageBps, targetContract, walletAddress }) => {
      const keyLeakErr = assertNoPrivateKeyFields({
        tokenIn,
        tokenOut,
        amountIn,
        maxSlippageBps,
        targetContract,
        walletAddress,
      });
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);
      try {
        const res = await executeInkSwap({
          tokenIn,
          tokenOut,
          amountIn,
          maxSlippageBps,
          targetContract,
          mainWallet: walletAddress,
          baseUrl,
        });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("EXECUTION_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 9. nado_place_order
  server.tool(
    "nado_place_order",
    "Open or close a market or limit order on Nado on Ink Chain (57073) using your connected dedicated agent wallet.",
    {
      symbol: z.string().min(1),
      side: z.enum(["buy", "sell"]),
      type: z.enum(["market", "limit"]),
      size: z.number().positive(),
      limitPrice: z.number().positive().optional(),
      targetContract: z.string().optional(),
      walletAddress: z.string().optional(),
    },
    async ({ symbol, side, type, size, limitPrice, targetContract, walletAddress }) => {
      const keyLeakErr = assertNoPrivateKeyFields({
        symbol,
        side,
        type,
        size,
        limitPrice,
        targetContract,
        walletAddress,
      });
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);
      if (type === "limit" && !limitPrice) {
        return formatMcpJsonError(
          makeGuardrailError(
            "INVALID_ORDER_PARAMS",
            "limitPrice is required when order type is 'limit'."
          )
        );
      }
      try {
        const res = await executeNadoOrder({
          symbol,
          side,
          type,
          size,
          limitPrice,
          targetContract,
          mainWallet: walletAddress,
          baseUrl,
        });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("EXECUTION_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 10. grid_check_compatibility
  server.tool(
    "grid_check_compatibility",
    "Explicitly evaluate whether a live market is currently compatible with grid trading using short-term ranging charts (1m, 5m, or 15m) and orderbook spread/liquidity. Always run this check first before deploying a grid bot.",
    {
      symbol: z.string().min(1).describe("Market symbol, e.g. 'ETH-PERP', 'BTC-PERP', 'SOL-PERP'"),
      interval: z
        .enum(["1m", "5m", "15m"])
        .default("5m")
        .describe("Short-term chart timeframe for ranging vs trending analysis"),
      lookbackCandles: z.number().int().min(20).max(120).default(60),
      gridCount: z.number().int().min(2).max(12).default(4),
    },
    async ({ symbol, interval, lookbackCandles, gridCount }) => {
      try {
        const result = await checkGridCompatibility({
          symbol,
          interval,
          lookbackCandles,
          gridCount,
        });
        return formatMcpJsonSuccess(result as unknown as Record<string, unknown>);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("GRID_CHECK_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 11. grid_deploy_bot
  server.tool(
    "grid_deploy_bot",
    "Deploy a customizable grid trading bot on Nado (neutral, long, or short ladder of maker limit orders). Runs the short-timeframe grid compatibility check first and blocks deployment if the market is trending or illiquid unless explicitly overridden.",
    {
      symbol: z.string().min(1).describe("Nado market symbol, e.g. 'ETH-PERP', 'BTC-PERP', 'SOL-PERP'"),
      interval: z.enum(["1m", "5m", "15m"]).default("5m"),
      mode: z.enum(["neutral", "long", "short"]).default("neutral"),
      lowerPrice: z.number().positive().optional().describe("Custom lower price bound in USD"),
      upperPrice: z.number().positive().optional().describe("Custom upper price bound in USD"),
      gridCount: z.number().int().min(2).max(12).default(4).describe("Number of limit price levels (2-12)"),
      notionalPerOrderUsd: z
        .number()
        .min(100)
        .optional()
        .describe("USD notional per grid level (Nado min is $100 per order)"),
      orderSize: z.number().positive().optional().describe("Optional fixed base asset size per level"),
      postOnly: z.boolean().default(true).describe("Place maker-only POST_ONLY limit orders"),
      allowIncompatibleOverride: z
        .boolean()
        .default(false)
        .describe("Set true only if user explicitly overrides an incompatible regime warning"),
      walletAddress: z.string().optional(),
    },
    async (args) => {
      const keyLeakErr = assertNoPrivateKeyFields(args as Record<string, unknown>);
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);

      try {
        const res = await deployNadoGrid({
          symbol: args.symbol,
          interval: args.interval,
          mode: args.mode,
          lowerPrice: args.lowerPrice,
          upperPrice: args.upperPrice,
          gridCount: args.gridCount,
          notionalPerOrderUsd: args.notionalPerOrderUsd,
          orderSize: args.orderSize,
          postOnly: args.postOnly,
          allowIncompatibleOverride: args.allowIncompatibleOverride,
          mainWallet: args.walletAddress,
          baseUrl,
        });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("GRID_DEPLOY_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 12. grid_cancel_orders
  server.tool(
    "grid_cancel_orders",
    "Cancel all active open limit/grid orders for a specific Nado market.",
    {
      symbol: z.string().min(1).describe("Nado market symbol whose open grid orders should be cancelled"),
      walletAddress: z.string().optional(),
    },
    async ({ symbol, walletAddress }) => {
      const keyLeakErr = assertNoPrivateKeyFields({ symbol, walletAddress });
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);

      try {
        const res = await cancelNadoProductOrders({ symbol, mainWallet: walletAddress });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("GRID_CANCEL_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 13. nado_withdraw
  server.tool(
    "nado_withdraw",
    "Withdraw Nado collateral/spot balance (e.g. USDT0, WETH, USDC, wSPYx) back to your burner EVM wallet on Ink Chain (57073), or directly to an explicit recipient EVM address. Only run when the user explicitly specifies the asset and amount (or withdrawAll: true).",
    {
      asset: z
        .string()
        .min(1)
        .describe("Nado spot collateral symbol to withdraw, e.g. 'USDT0', 'USDC', 'WETH', 'wSPYx'"),
      amount: z
        .number()
        .positive()
        .optional()
        .describe("Explicit token amount to withdraw (omit if withdrawAll is true)"),
      withdrawAll: z
        .boolean()
        .default(false)
        .describe("Set true only when user explicitly requests withdrawing all available balance"),
      recipientAddress: z
        .string()
        .optional()
        .describe("Optional EVM 0x destination address (defaults to your connected burner EVM wallet)"),
      spotLeverage: z
        .boolean()
        .default(false)
        .describe("Leave false to prevent borrowing while withdrawing"),
      walletAddress: z.string().optional(),
    },
    async (args) => {
      const keyLeakErr = assertNoPrivateKeyFields(args as Record<string, unknown>);
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);

      try {
        const res = await withdrawFromNado({
          asset: args.asset,
          amount: args.amount,
          withdrawAll: args.withdrawAll,
          recipientAddress: args.recipientAddress,
          spotLeverage: args.spotLeverage,
          mainWallet: args.walletAddress,
        });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("NADO_WITHDRAW_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  // 14. evm_transfer
  server.tool(
    "evm_transfer",
    "Transfer native ETH or any ERC-20 token (USDT0, USDC, USDG, WETH, KBTC, wSPYx, or any explicit 0x token address) from your connected burner EVM wallet on Ink Chain (57073) to another EVM address. Only run when the user explicitly states destination, asset, and amount (or sendAll: true).",
    {
      asset: z
        .string()
        .min(1)
        .describe("Token symbol ('ETH', 'USDT0', 'USDC', 'WETH', 'wSPYx') or 0x ERC-20 contract address"),
      toAddress: z.string().describe("Explicit destination 0x EVM address"),
      amount: z
        .number()
        .positive()
        .optional()
        .describe("Explicit token amount to transfer (omit if sendAll is true)"),
      sendAll: z
        .boolean()
        .default(false)
        .describe("Set true only when user explicitly asks to send their full balance (reserves ETH gas automatically)"),
      walletAddress: z.string().optional(),
    },
    async (args) => {
      const keyLeakErr = assertNoPrivateKeyFields(args as Record<string, unknown>);
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);

      try {
        const res = await transferOnInkEvm({
          asset: args.asset,
          toAddress: args.toAddress,
          amount: args.amount,
          sendAll: args.sendAll,
          mainWallet: args.walletAddress,
        });
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("EVM_TRANSFER_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );

  return server;
}
