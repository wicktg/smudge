import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
  sanitizeErrorMessage,
} from "../../security/errors.js";
import { assertNoPrivateKeyFields } from "../../security/validator.js";
import { checkGridCompatibility, deployNadoGrid } from "../../services/grid.js";
import { cancelNadoProductOrders } from "../../services/nado.js";

export function registerGridTools(server: McpServer) {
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
}
