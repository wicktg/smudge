import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  formatMcpJsonError,
  formatMcpJsonSuccess,
  makeGuardrailError,
  sanitizeErrorMessage,
} from "../../security/errors.js";
import { assertNoPrivateKeyFields } from "../../security/validator.js";
import { transferOnInkEvm, withdrawFromNado } from "../../services/transfer.js";

export function registerTransferTools(server: McpServer) {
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
}
