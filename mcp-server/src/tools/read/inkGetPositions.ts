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
import { fetchInkPositions } from "../../services/nado.js";

export function registerInkGetPositions(server: McpServer) {
  server.tool(
    "ink_get_positions",
    "Inspect open perpetual and spot positions, entry prices, unrealized PnL, and liquidation levels on Ink Chain (57073).",
    {
      wallet: z.enum(["main", "agent"]).default("agent"),
      address: z.string().optional().describe("Optional explicit 0x address override"),
    },
    async ({ wallet, address }) => {
      let target = address;
      if (!target) {
        const session = await getGuardrailStore().getActiveDefaultSession();
        if (!session) {
          return formatMcpJsonError(
            makeGuardrailError("GUARDRAIL_SESSION_NOT_FOUND", "No scoped session found.")
          );
        }
        target = wallet === "main" ? session.main_wallet_address : session.agent_wallet_address;
      }

      if (!isAddress(target)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid EVM address: ${target}`)
        );
      }

      try {
        const data = await fetchInkPositions(target);
        return formatMcpJsonSuccess(data);
      } catch (err) {
        return formatMcpJsonError(
          makeGuardrailError("NADO_API_ERROR", sanitizeErrorMessage(err))
        );
      }
    }
  );
}
