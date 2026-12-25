import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatMcpJsonError, formatMcpJsonSuccess, sanitizeErrorMessage } from "../../security/errors.js";
import { makeGuardrailError } from "../../security/errors.js";
import { assertNoPrivateKeyFields } from "../../security/validator.js";
import { executeInkSwap } from "../../services/swap.js";

export function registerExecuteSwap(server: McpServer) {
  server.tool(
    "execute_swap",
    "Execute a token swap through approved Ink Chain (57073) DEX or xStocks aggregator routes within active daily spend caps and slippage tolerances.",
    {
      tokenIn: z.string().min(1).describe("Input token symbol, e.g. USDG or ETH"),
      tokenOut: z.string().min(1).describe("Output token symbol, e.g. wSPYx or ETH"),
      amountIn: z.number().positive().describe("Token input amount"),
      maxSlippageBps: z.number().int().min(1).max(500).default(50),
      targetContract: z
        .string()
        .optional()
        .describe("Optional explicit router address (must match session allowlist)"),
      mainWallet: z.string().optional(),
    },
    async (args) => {
      const keyLeakErr = assertNoPrivateKeyFields(args as unknown as Record<string, unknown>);
      if (keyLeakErr) return formatMcpJsonError(keyLeakErr);

      try {
        const res = await executeInkSwap(args);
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
