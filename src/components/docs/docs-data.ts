export type DocPageId =
  | "overview"
  | "quickstart"
  | "security"
  | "tools"
  | "networks"
  | "token"
  | "faq";

export interface DocHeading {
  id: string;
  label: string;
  level: 2 | 3;
}

export interface DocPageMeta {
  id: DocPageId;
  title: string;
  sidebarTitle: string;
  subtitle: string;
  keywords: string[];
  headings: DocHeading[];
}

export const DOC_PAGES: ReadonlyArray<DocPageMeta> = [
  {
    id: "overview",
    title: "Overview",
    sidebarTitle: "Overview",
    subtitle:
      "Connect AI clients to Ink Chain (57073) over Streamable HTTP with verifiable Scoped Autonomy.",
    keywords: ["overview", "mcp", "streamable http", "architecture", "ink chain", "57073"],
    headings: [
      { id: "what-is-smudge", label: "What Smudge MCP is", level: 2 },
      { id: "core-problem", label: "Core problem solved", level: 2 },
      { id: "architecture", label: "High-level architecture", level: 2 },
    ],
  },
  {
    id: "quickstart",
    title: "Quickstart (Connect in 60 Seconds)",
    sidebarTitle: "Quickstart",
    subtitle:
      "Add https://smudgemcp.xyz/mcp to Claude, ChatGPT, or Cursor and run your first Ink Chain query.",
    keywords: ["quickstart", "claude", "chatgpt", "cursor", "setup", "url", "prompts"],
    headings: [
      { id: "endpoint", label: "Connector endpoint", level: 2 },
      { id: "client-setup", label: "Client setup", level: 2 },
      { id: "starter-prompts", label: "Starter prompts to test", level: 2 },
    ],
  },
  {
    id: "security",
    title: "Security & Dedicated Wallets",
    sidebarTitle: "Security & Dedicated Wallets",
    subtitle:
      "Isolate primary funds completely by generating a fresh dedicated agent wallet with hard Supabase spending caps.",
    keywords: ["security", "dedicated wallet", "burner", "primary wallet", "caps", "revoke", "expiry"],
    headings: [
      { id: "key-isolation", label: "Never use your primary wallet", level: 2 },
      { id: "session-key-lifecycle", label: "Dedicated wallet lifecycle", level: 2 },
      { id: "guardrail-enforcement", label: "On-chain guardrail enforcement", level: 2 },
      { id: "instant-revocation", label: "Instant revocation", level: 2 },
    ],
  },
  {
    id: "tools",
    title: "MCP Tool Reference",
    sidebarTitle: "MCP Tool Reference",
    subtitle:
      "Schemas, arguments, and structured JSON responses for all 15 tools exposed by Smudge MCP.",
    keywords: [
      "tools",
      "agent_connect_wallet",
      "ink_get_balances",
      "nado_get_markets",
      "market_get_analysis",
      "ink_get_positions",
      "agent_get_status",
      "agent_update_limits",
      "execute_swap",
      "nado_place_order",
      "grid_check_compatibility",
      "grid_deploy_bot",
      "grid_cancel_orders",
      "nado_withdraw",
      "evm_transfer",
      "tx_status",
    ],
    headings: [
      { id: "tool-matrix", label: "Tool summary", level: 2 },
      { id: "read-only-tools", label: "Read-only & market intelligence tools", level: 2 },
      { id: "guardrail-tools", label: "Wallet & guardrail tools", level: 2 },
      { id: "execution-tools", label: "Trading, grid & transfer tools", level: 2 },
    ],
  },
  {
    id: "networks",
    title: "Supported Networks & Protocols",
    sidebarTitle: "Supported Networks & Protocols",
    subtitle:
      "Network parameters for Ink Chain (57073) alongside supported Nado, xStocks, and Ink DEX venues.",
    keywords: ["networks", "ink", "57073", "rpc", "explorer", "nado", "xstocks", "kyberswap"],
    headings: [
      { id: "ink-chain", label: "Ink Chain (57073)", level: 2 },
      { id: "nado-protocol", label: "Nado integration", level: 2 },
      { id: "xstocks-protocol", label: "xStocks & Ink DEX routing", level: 2 },
    ],
  },
  {
    id: "token",
    title: "$SMUDGE Token",
    sidebarTitle: "$SMUDGE Token",
    subtitle:
      "Ecosystem utility (100k $SMUDGE minimum for curated strategies & copy trading), 1% base fee + 0.5% hook fee (100% auto-burn), agent wallet airdrops, live CA, and fake-token warnings.",
    keywords: [
      "token",
      "smudge",
      "100k",
      "fee",
      "hook fee",
      "burn",
      "auto-burn",
      "1%",
      "0.5%",
      "copy trading",
      "curated strategies",
      "airdrop",
      "agent wallet",
      "contract address",
      "ca",
      "0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8",
      "hookit",
      "fake tokens",
    ],
    headings: [
      { id: "utility-model", label: "Utility & access tiers", level: 2 },
      { id: "swap-fee-burn", label: "Swap fees & 100% auto-burn", level: 2 },
      { id: "agent-wallet-airdrops", label: "Active MCP user airdrops", level: 2 },
      { id: "contract-address", label: "Official Contract Address", level: 2 },
      { id: "fake-token-warning", label: "Stay safe from fake tokens", level: 2 },
    ],
  },
  {
    id: "faq",
    title: "FAQ & Troubleshooting",
    sidebarTitle: "FAQ & Troubleshooting",
    subtitle:
      "Diagnostics for connector errors, blocked executions, spending caps, and agent key recovery.",
    keywords: ["faq", "troubleshooting", "errors", "blocked", "spending limits", "revoke"],
    headings: [
      { id: "connection-errors", label: "Connection errors", level: 2 },
      { id: "blocked-transactions", label: "Blocked transactions", level: 2 },
      { id: "limits-and-revocation", label: "Limits and key revocation", level: 2 },
    ],
  },
];
