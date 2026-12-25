import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
  sanitizeErrorMessage,
} from "../../security/errors.js";
import { fetchMarketAnalysis } from "../../services/marketAnalysis.js";

export function registerMarketGetAnalysis(server: McpServer) {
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
}
