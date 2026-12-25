import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatMcpJsonError, formatMcpJsonSuccess, makeGuardrailError, sanitizeErrorMessage } from "../../security/errors.js";
import { fetchNadoMarkets } from "../../services/nado.js";

export function registerNadoGetMarkets(server: McpServer) {
  server.tool(
    "nado_get_markets",
    "Return real-time oracle mark prices, bid/ask quotes, funding rates, and open interest from Nado Gateway on Ink Chain (57073).",
    {
      symbols: z
        .array(z.string())
        .optional()
        .describe("Optional filter of market symbols, e.g. ['ETH-PERP', 'BTC-PERP', 'wSPYx']"),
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
}
