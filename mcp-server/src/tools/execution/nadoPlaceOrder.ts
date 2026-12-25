import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
  sanitizeErrorMessage,
} from "../../security/errors.js";
import { assertNoPrivateKeyFields } from "../../security/validator.js";
import { executeNadoOrder } from "../../services/nado.js";

export function registerNadoPlaceOrder(server: McpServer) {
  server.tool(
    "nado_place_order",
    "Open or close a market or limit order on Nado on Ink Chain (57073) using the scoped agent key.",
    {
      symbol: z.string().min(1).describe("Market symbol, e.g. ETH-PERP or BTC-PERP"),
      side: z.enum(["buy", "sell"]),
      type: z.enum(["market", "limit"]),
      size: z.number().positive().describe("Base unit order size"),
      limitPrice: z.number().positive().optional().describe("Limit price in USD for limit orders"),
      targetContract: z
        .string()
        .optional()
        .describe("Optional explicit Nado contract address (must match session allowlist)"),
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
        const res = await executeNadoOrder(args);
        if (!res.ok) return formatMcpJsonError(res.error);
        return formatMcpJsonSuccess(res.data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("EXECUTION_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );
}
