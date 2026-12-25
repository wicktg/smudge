import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAddress, type Address } from "viem";
import { z } from "zod";
import { getGuardrailStore } from "../../db/guardrails.js";
import { formatMcpJsonError, formatMcpJsonSuccess, makeGuardrailError } from "../../security/errors.js";
import { fetchInkWalletBalances } from "../../services/inkTokens.js";

export function registerInkGetBalances(server: McpServer) {
  server.tool(
    "ink_get_balances",
    "Fetch ETH, USDG, and ERC-20 balances on Ink Chain (57073) for the main or scoped agent wallet.",
    {
      wallet: z
        .enum(["main", "agent"])
        .default("agent")
        .describe("Which linked wallet to inspect: main or scoped agent wallet"),
      address: z
        .string()
        .optional()
        .describe("Optional explicit 0x Ink address override"),
    },
    async ({ wallet, address }) => {
      const store = getGuardrailStore();
      let targetAddress: string | undefined = address;

      if (!targetAddress) {
        const session = await store.getActiveDefaultSession();
        if (!session) {
          return formatMcpJsonError(
            makeGuardrailError(
              "GUARDRAIL_SESSION_NOT_FOUND",
              "No active scoped session found to resolve wallet address."
            )
          );
        }
        targetAddress =
          wallet === "main" ? session.main_wallet_address : session.agent_wallet_address;
      }

      if (!isAddress(targetAddress)) {
        return formatMcpJsonError(
          makeGuardrailError("INVALID_ADDRESS", `Invalid EVM wallet address: ${targetAddress}`)
        );
      }

      const data = await fetchInkWalletBalances(targetAddress as Address);
      return formatMcpJsonSuccess(data);
    }
  );
}
