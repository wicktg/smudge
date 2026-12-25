import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerNadoPlaceOrder } from "./execution/nadoPlaceOrder.js";
import { registerExecuteSwap } from "./execution/executeSwap.js";
import { registerTransferTools } from "./execution/transferTools.js";
import { registerGridTools } from "./grid/gridTools.js";
import { registerAgentConnectWallet } from "./guardrails/agentConnectWallet.js";
import { registerAgentGetStatus } from "./guardrails/agentGetStatus.js";
import { registerAgentUpdateLimits } from "./guardrails/agentUpdateLimits.js";
import { registerInkGetBalances } from "./read/inkGetBalances.js";
import { registerInkGetPositions } from "./read/inkGetPositions.js";
import { registerMarketGetAnalysis } from "./read/marketGetAnalysis.js";
import { registerNadoGetMarkets } from "./read/nadoGetMarkets.js";
import { registerTxStatus } from "./read/txStatus.js";

export function createSmudgeMcpServer(): McpServer {
  const server = new McpServer({
    name: "smudge-mcp",
    version: "0.1.0",
  });

  // Read-only tools
  registerInkGetBalances(server);
  registerNadoGetMarkets(server);
  registerMarketGetAnalysis(server);
  registerInkGetPositions(server);
  registerTxStatus(server);

  // Wallet & Guardrail tools
  registerAgentConnectWallet(server);
  registerAgentGetStatus(server);
  registerAgentUpdateLimits(server);

  // Scoped execution tools
  registerExecuteSwap(server);
  registerNadoPlaceOrder(server);
  registerTransferTools(server);

  // Grid trading tools
  registerGridTools(server);

  return server;
}
