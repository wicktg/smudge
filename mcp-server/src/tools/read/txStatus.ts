import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isHex, type Hex } from "viem";
import { z } from "zod";
import { formatMcpJsonError, formatMcpJsonSuccess, makeGuardrailError } from "../../security/errors.js";
import { fetchInkTxStatus } from "../../services/inkTokens.js";

export function registerTxStatus(server: McpServer) {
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
}
