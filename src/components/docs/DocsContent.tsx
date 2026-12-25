import {
  Callout,
  ClientSetupTabs,
  CodeBlock,
  CopyButton,
  DocTable,
  SectionHeading,
} from "./DocsPrimitives";
import type { DocPageId } from "./docs-data";

const ARCHITECTURE_DIAGRAM = `+--------------------+      Streamable HTTP       +----------------------+
| AI Client          | <------------------------> | Smudge MCP Server    |
| Claude / ChatGPT / |   POST /mcp (JSON-RPC)     | Tool Router & Policy |
| Cursor             |                            | Guardrail Engine     |
+--------------------+                            +----------+-----------+
                                                             |
                                                             | Scoped Session Key
                                                             | (Daily Cap + Allowlist)
                                                             v
                                                  +----------------------+
                                                  | Ink Chain (57073)    |
                                                  | Nado / xStocks / DEX |
                                                  +----------------------+`;

export function DocsContent({ pageId }: { pageId: DocPageId }) {
  switch (pageId) {
    case "overview":
      return (
        <div>
          <SectionHeading id="what-is-smudge">What Smudge MCP is</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge is a remote Model Context Protocol (MCP) server built natively for{" "}
            <span className="font-mono text-[13.5px] text-white">Ink Chain (57073)</span>. It
            exposes wallet telemetry, market state, and bounded on-chain execution over{" "}
            <span className="font-mono text-[13.5px] text-white">Streamable HTTP</span> so MCP
            clients including <span className="text-white">Claude</span>,{" "}
            <span className="text-white">ChatGPT</span>, and{" "}
            <span className="text-white">Cursor</span> can inspect positions and settle trades from
            natural-language prompts.
          </p>

          <Callout type="info" title="Protocol standard">
            Smudge implements the MCP Streamable HTTP transport at{" "}
            <span className="font-mono text-[13px] text-white">https://smudgemcp.xyz/mcp</span>.
            No local binary installation or browser extension is required.
          </Callout>

          <SectionHeading id="core-problem">Core problem solved</SectionHeading>
          <p className="mb-3 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Using general-purpose AI assistants with on-chain execution traditionally forces a bad
            tradeoff between friction and key custody:
          </p>
          <ul className="mb-5 list-disc space-y-2 pl-5 font-sans text-[14.5px] leading-[1.65] text-[#C8CFE8]">
            <li>
              <strong className="font-medium text-white">Manual relay friction:</strong> Copying
              raw calldata, token addresses, and slippage quotes between terminal windows and wallet
              popups breaks multi-step workflows.
            </li>
            <li>
              <strong className="font-medium text-white">Excessive key exposure:</strong> Passing
              a primary wallet private key into local scripts or prompt context grants unbounded
              control over every asset on the account.
            </li>
            <li>
              <strong className="font-medium text-white">Missing execution bounds:</strong> Plain
              RPC wrappers cannot enforce contract allowlists, per-day USD spend caps, or expiry
              timers independently of the model.
            </li>
          </ul>
          <p className="font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge resolves this using a <strong className="font-medium text-white">user-generated dedicated agent wallet</strong>: you create a fresh burner wallet yourself, fund it only with working trading capital, and give your AI client strictly bounded execution power enforced below the LLM layer.
          </p>

          <SectionHeading id="architecture">High-level architecture</SectionHeading>
          <p className="mb-3 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Every tool call passes through policy validation before reaching the{" "}
            <span className="font-mono text-[13.5px] text-white">Ink Chain (57073)</span> RPC layer:
          </p>
          <CodeBlock title="architecture" language="text" code={ARCHITECTURE_DIAGRAM} />
        </div>
      );

    case "quickstart":
      return (
        <div>
          <SectionHeading id="endpoint">Connector endpoint</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            All supported MCP clients connect to the single Streamable HTTP endpoint below:
          </p>

          <div className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.1] bg-[#07080D] px-4 py-3">
            <code className="break-all font-mono text-[13.5px] text-[#B3C7FF]">
              https://smudgemcp.xyz/mcp
            </code>
            <CopyButton text="https://smudgemcp.xyz/mcp" label="Copy URL" />
          </div>

          <Callout type="warning" title="Never use your primary wallet">
            Always generate a fresh, dedicated burner wallet in MetaMask, Rabby, or a local script
            for Smudge. Never enter or expose your primary wallet or cold storage private key.
          </Callout>

          <SectionHeading id="client-setup">Client setup</SectionHeading>
          <p className="mb-2 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Choose your MCP host below to configure Smudge in under 60 seconds:
          </p>
          <ClientSetupTabs />

          <SectionHeading id="starter-prompts">Starter prompts to test</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Connect your dedicated burner wallet and verify live Ink telemetry with these prompts:
          </p>

          <CodeBlock
            title="1. Connect your dedicated burner wallet"
            language="text"
            code="Connect my dedicated Ink trading wallet 0x<DEDICATED_BURNER_PRIVATE_KEY> using agent_connect_wallet with a $500 daily cap, $250 per-tx cap, and 50 bps max slippage."
          />
          <CodeBlock
            title="2. Inspect balances and live Nado markets"
            language="text"
            code="Check my agent wallet balances on Ink Chain (57073) and pull live Nado market prices and funding rates."
          />
          <CodeBlock
            title="3. Route a bounded swap"
            language="text"
            code="Swap 100 USDG into wSPYx on Ink Chain using approved routes, then confirm settlement with tx_status."
          />
        </div>
      );

    case "security":
      return (
        <div>
          <SectionHeading id="key-isolation">Never use your primary wallet</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge is built around isolated burner wallets generated directly by you. Never share
            or pass the private key or seed phrase of your primary wallet or hardware vault to
            Claude, ChatGPT, or any chatbot. Create a brand-new account solely for AI trading and
            fund it only with working capital you are comfortable allocating.
          </p>

          <Callout type="warning" title="Primary wallet isolation rule">
            Always create a fresh dedicated wallet for Smudge MCP. Treat the funds deposited into
            that agent wallet as your hard ceiling.
          </Callout>

          <SectionHeading id="session-key-lifecycle">Dedicated wallet lifecycle</SectionHeading>
          <p className="mb-3 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            You stay in control of when and how your dedicated agent wallet can execute:
          </p>
          <DocTable
            headers={["Stage", "Action", "Storage & Custody"]}
            rows={[
              [
                <span key="s1" className="font-mono text-white">1. Generate</span>,
                "Create a fresh EVM wallet yourself and fund it with working ETH/USDG on Ink",
                "Self-custodied by you",
              ],
              [
                <span key="s2" className="font-mono text-white">2. Connect</span>,
                "Connect that dedicated key via agent_connect_wallet with hard USD spend limits",
                "AES-256-GCM encrypted in Supabase",
              ],
              [
                <span key="s3" className="font-mono text-white">3. Execute</span>,
                "Sign swaps and Nado orders strictly within daily caps and allowlists",
                "Ephemeral in-memory decrypt per tx",
              ],
              [
                <span key="s4" className="font-mono text-white">4. Revoke</span>,
                "Call agent_update_limits with action: revoke to pause or wipe key immediately",
                "Key overwritten in DB immediately",
              ],
            ]}
          />

          <SectionHeading id="guardrail-enforcement">On-chain guardrail enforcement</SectionHeading>
          <p className="mb-3 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            If an AI model hallucinates parameters, misreads a prompt, or attempts an out-of-policy
            destination address, the request is rejected before signing. Every connected agent
            wallet enforces four independent bounds:
          </p>
          <ul className="mb-5 list-disc space-y-2 pl-5 font-sans text-[14.5px] leading-[1.65] text-[#C8CFE8]">
            <li>
              <strong className="font-medium text-white">Hard spending caps:</strong> Rolling
              24-hour and per-transaction USD limits prevent cumulative overspend.
            </li>
            <li>
              <strong className="font-medium text-white">Protocol allowlists:</strong> Execution is
              restricted strictly to approved contracts on Ink Chain (such as{" "}
              <span className="font-mono text-[13px] text-white">Nado</span> and{" "}
              <span className="font-mono text-[13px] text-white">xStocks</span> routers). Arbitrary
              transfers and unapproved selectors fail automatically.
            </li>
            <li>
              <strong className="font-medium text-white">Slippage ceiling:</strong> Swap routes
              reject fills exceeding your configured basis-point tolerance.
            </li>
            <li>
              <strong className="font-medium text-white">Expiry windows:</strong> Sessions expire
              automatically after their TTL (for example 7d or 30d).
            </li>
          </ul>

          <SectionHeading id="instant-revocation">Instant revocation</SectionHeading>
          <Callout type="warning" title="Emergency pause and wipe">
            You can pause trading or wipe your stored burner key at any time by prompting{" "}
            <span className="font-mono text-[13px] text-white">agent_update_limits</span> with{" "}
            <span className="font-mono text-[13px] text-white">action: &quot;revoke&quot;</span>.
          </Callout>
        </div>
      );

    case "tools":
      return (
        <div>
          <SectionHeading id="tool-matrix">Tool summary</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge exposes 8 focused MCP tools partitioned by privilege tier: read-only telemetry,
            session guardrails, and bounded execution on{" "}
            <span className="font-mono text-[13.5px] text-white">Ink Chain (57073)</span>.
          </p>

          <DocTable
            headers={["Tool", "Tier", "State Change", "Summary"]}
            rows={[
              [
                <code key="t1" className="font-mono text-[12.5px] text-[#B3C7FF]">ink_get_balances</code>,
                "Read-only",
                "No",
                "Fetch ETH, USDG, and ERC-20 balances for main or scoped wallet.",
              ],
              [
                <code key="t2" className="font-mono text-[12.5px] text-[#B3C7FF]">nado_get_markets</code>,
                "Read-only",
                "No",
                "Return live mark prices, funding rates, and open interest on Nado and xStocks.",
              ],
              [
                <code key="t3" className="font-mono text-[12.5px] text-[#B3C7FF]">ink_get_positions</code>,
                "Read-only",
                "No",
                "Inspect open perpetual/spot positions, entry prices, PnL, and liquidation levels.",
              ],
              [
                <code key="t0" className="font-mono text-[12.5px] text-[#B3C7FF]">agent_connect_wallet</code>,
                "Guardrails",
                "DB Store",
                "Connect a user-generated dedicated burner wallet with hard caps (never primary wallet).",
              ],
              [
                <code key="t4" className="font-mono text-[12.5px] text-[#B3C7FF]">agent_get_status</code>,
                "Guardrails",
                "No",
                "Read remaining daily cap, approved contracts, pause state, and expiry.",
              ],
              [
                <code key="t5" className="font-mono text-[12.5px] text-[#B3C7FF]">agent_update_limits</code>,
                "Guardrails",
                "DB Store",
                "Update caps, pause/resume trading, or wipe the stored agent key immediately.",
              ],
              [
                <code key="t6" className="font-mono text-[12.5px] text-[#B3C7FF]">execute_swap</code>,
                "Execution",
                "On-chain",
                "Execute token swaps through approved Ink DEX routes within key bounds.",
              ],
              [
                <code key="t7" className="font-mono text-[12.5px] text-[#B3C7FF]">nado_place_order</code>,
                "Execution",
                "On-chain",
                "Open or close market/limit orders on Nado using the scoped agent key.",
              ],
              [
                <code key="t8" className="font-mono text-[12.5px] text-[#B3C7FF]">tx_status</code>,
                "Execution",
                "No",
                "Verify transaction finality, gas spent, and Ink Explorer link.",
              ],
            ]}
          />

          <SectionHeading id="read-only-tools">Read-only tools</SectionHeading>

          <SectionHeading id="ink_get_balances" level={3}>ink_get_balances</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Returns native <span className="font-mono text-[13px] text-white">ETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDG</span>, and ERC-20 balances on
            chain <span className="font-mono text-[13px] text-white">57073</span>.
          </p>
          <CodeBlock
            title="ink_get_balances · Input & Response"
            language="json"
            code={`// Input
{
  "wallet": "agent" // "main" | "agent"
}

// Response
{
  "chainId": 57073,
  "address": "0x71C...9A42",
  "balances": [
    { "symbol": "ETH", "amount": "0.1840", "usdValue": "628.95" },
    { "symbol": "USDG", "amount": "1420.00", "usdValue": "1420.00" },
    { "symbol": "wSPYx", "amount": "0.4208", "usdValue": "250.00" }
  ]
}`}
          />

          <SectionHeading id="nado_get_markets" level={3}>nado_get_markets</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Queries live mark prices, 1h funding rates, and open interest across Nado and xStocks
            markets.
          </p>
          <CodeBlock
            title="nado_get_markets · Input & Response"
            language="json"
            code={`// Input
{
  "symbols": ["ETH-PERP", "wSPYx-USDG"]
}

// Response
{
  "chainId": 57073,
  "markets": [
    { "symbol": "ETH-PERP", "markPrice": "3418.20", "fundingRate1h": "0.00012", "openInterestUsd": "18420500" },
    { "symbol": "wSPYx-USDG", "markPrice": "594.10", "fundingRate1h": "0.00000", "openInterestUsd": "3120400" }
  ]
}`}
          />

          <SectionHeading id="ink_get_positions" level={3}>ink_get_positions</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Lists active perpetual and spot positions with entry price, unrealized PnL, and
            liquidation threshold.
          </p>
          <CodeBlock
            title="ink_get_positions · Input & Response"
            language="json"
            code={`// Input
{
  "wallet": "agent"
}

// Response
{
  "chainId": 57073,
  "positions": [
    {
      "market": "ETH-PERP",
      "side": "long",
      "size": "0.50",
      "entryPrice": "3350.00",
      "unrealizedPnlUsd": "+34.10",
      "liquidationPrice": "2740.00"
    }
  ]
}`}
          />

          <SectionHeading id="guardrail-tools">Wallet &amp; guardrail tools</SectionHeading>

          <SectionHeading id="agent_connect_wallet" level={3}>agent_connect_wallet</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Encrypts and binds a fresh, user-generated dedicated burner wallet key with strict spend
            caps in Supabase. Never use your primary wallet.
          </p>
          <CodeBlock
            title="agent_connect_wallet · Input & Response"
            language="json"
            code={`// Input
{
  "privateKey": "0x<DEDICATED_BURNER_PRIVATE_KEY>",
  "dailyCapUsd": 500,
  "perTxCapUsd": 250,
  "maxSlippageBps": 50
}

// Response
{
  "ok": true,
  "status": "active",
  "agentWalletAddress": "0x71C...9A42",
  "dailyCapUsd": 500
}`}
          />

          <SectionHeading id="agent_get_status" level={3}>agent_get_status</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Inspects the connected dedicated wallet policy, including remaining daily cap and expiry time.
          </p>
          <CodeBlock
            title="agent_get_status · Input & Response"
            language="json"
            code={`// Input
{}

// Response
{
  "status": "active",
  "agentWalletAddress": "0x71C...9A42",
  "dailyCapUsd": 500,
  "remainingDailyUsd": 250,
  "maxSlippageBps": 50,
  "allowedProtocols": ["nado", "xstocks", "dex"],
  "expiresAt": "2027-01-25T00:00:00Z"
}`}
          />

          <SectionHeading id="agent_update_limits" level={3}>agent_update_limits</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Modifies caps, pauses or resumes trading, or revokes and wipes the stored agent key.
          </p>
          <CodeBlock
            title="agent_update_limits · Input & Response"
            language="json"
            code={`// Input
{
  "action": "update", // "update" | "pause" | "resume" | "revoke"
  "dailyCapUsd": 750,
  "maxSlippageBps": 40
}

// Response
{
  "ok": true,
  "action": "update",
  "status": "active",
  "dailyCapUsd": 750
}`}
          />

          <SectionHeading id="execution-tools">Execution tools</SectionHeading>

          <SectionHeading id="execute_swap" level={3}>execute_swap</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Routes a swap across allowlisted Ink DEX aggregators strictly within remaining USD cap
            and slippage tolerance.
          </p>
          <CodeBlock
            title="execute_swap · Input & Response"
            language="json"
            code={`// Input
{
  "tokenIn": "USDG",
  "tokenOut": "wSPYx",
  "amountIn": "250.00",
  "maxSlippageBps": 50
}

// Response
{
  "status": "submitted",
  "txHash": "0x9c4e...31b8",
  "expectedOut": "0.4208",
  "route": "ink-aggregator-v2"
}`}
          />

          <SectionHeading id="nado_place_order" level={3}>nado_place_order</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Submits a market or limit order on Nado using the active scoped agent key.
          </p>
          <CodeBlock
            title="nado_place_order · Input & Response"
            language="json"
            code={`// Input
{
  "symbol": "ETH-PERP",
  "side": "buy",
  "type": "limit",
  "size": "0.15",
  "limitPrice": "3395.00"
}

// Response
{
  "status": "open",
  "orderId": "nado_9041827",
  "txHash": "0x41da...77f0"
}`}
          />

          <SectionHeading id="tx_status" level={3}>tx_status</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Polls settlement status on Ink Chain (<span className="font-mono text-white">57073</span>)
            and returns block finality, gas cost, and explorer link.
          </p>
          <CodeBlock
            title="tx_status · Input & Response"
            language="json"
            code={`// Input
{
  "txHash": "0x9c4e...31b8"
}

// Response
{
  "chainId": 57073,
  "status": "confirmed",
  "blockNumber": 14820411,
  "gasUsedEth": "0.00000062",
  "explorerUrl": "https://explorer.inkonchain.com/tx/0x9c4e...31b8"
}`}
          />
        </div>
      );

    case "networks":
      return (
        <div>
          <SectionHeading id="ink-chain">Ink Chain (57073)</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge executes exclusively on Ink Chain mainnet (<span className="font-mono text-white">57073</span>),
            an OP Stack Layer 2 settled to Ethereum.
          </p>

          <DocTable
            headers={["Property", "Value"]}
            rows={[
              ["Network Name", "Ink Mainnet"],
              ["Chain ID", <code key="cid" className="font-mono text-white">57073</code>],
              ["Native Gas Token", <code key="gas" className="font-mono text-white">ETH</code>],
              [
                "Public RPC",
                <code key="rpc" className="font-mono text-[#B3C7FF]">https://rpc-gel.inkonchain.com</code>,
              ],
              [
                "Block Explorer",
                <code key="exp" className="font-mono text-[#B3C7FF]">https://explorer.inkonchain.com</code>,
              ],
              [
                "MCP Endpoint",
                <code key="mcp" className="font-mono text-[#B3C7FF]">https://smudgemcp.xyz/mcp</code>,
              ],
            ]}
          />

          <SectionHeading id="nado-protocol">Nado integration</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge integrates Nado spot and perpetual markets directly via{" "}
            <span className="font-mono text-[13px] text-white">nado_get_markets</span> and{" "}
            <span className="font-mono text-[13px] text-white">nado_place_order</span>. Agents can
            read real-time orderbook prices, inspect funding rates, and submit size-bounded market or
            limit orders without leaving your MCP client.
          </p>

          <SectionHeading id="xstocks-protocol">xStocks integration</SectionHeading>
          <p className="font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Tokenized equity markets under <span className="text-white">xStocks</span> (such as{" "}
            <span className="font-mono text-[13px] text-white">wSPYx</span>) are routable through
            approved Ink DEX liquidity paths using{" "}
            <span className="font-mono text-[13px] text-white">execute_swap</span> with USDG or ETH
            pairs, constrained by the exact same slippage and daily spend policy.
          </p>
        </div>
      );

    case "token":
      return (
        <div>
          <SectionHeading id="utility-model">Fee and utility overview</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Connecting the Smudge MCP server and running standard read, guardrail, swap, and order
            workflows on <span className="font-mono text-white">Ink Chain (57073)</span> is free.
            Users pay only standard Ink network gas and underlying DEX/venue protocol fees.
          </p>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            <span className="font-mono text-[13.5px] text-white">$SMUDGE</span> is the native
            ecosystem token on Ink Chain, reserved for optional future holder perks:
          </p>
          <ul className="mb-5 list-disc space-y-2 pl-5 font-sans text-[14.5px] leading-[1.65] text-[#C8CFE8]">
            <li>Elevated MCP request rate limits for high-frequency multi-agent workflows.</li>
            <li>Priority transaction routing during peak Ink block congestion.</li>
            <li>Extended active session key slots per primary wallet.</li>
          </ul>

          <SectionHeading id="contract-address">Official Contract Address</SectionHeading>
          <div className="my-4 rounded-xl border border-white/[0.1] bg-[#07080D] p-4">
            <div className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-[#7D86A4]">
              Ink Chain (57073) Contract Address (CA)
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <code className="font-mono text-[13.5px] text-[#E6ECFF]">
                0x0000000000000000000000000000000000000000 (Pending Official Launch)
              </code>
            </div>
          </div>

          <Callout type="warning" title="Verify before interacting">
            Beware of unofficial deployments, spoofed tickers, or unverified bridges claiming to be{" "}
            <span className="font-mono text-white">$SMUDGE</span>. Only trust contract addresses
            published here in the official Smudge documentation and our verified X account.
          </Callout>
        </div>
      );

    case "faq":
      return (
        <div>
          <SectionHeading id="connection-errors">Connection errors</SectionHeading>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1 font-sans text-[15.5px] font-medium text-white">
                Why does my client fail to connect to the MCP server?
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Confirm the URL is set to{" "}
                <span className="font-mono text-[13px] text-white">https://smudgemcp.xyz/mcp</span>{" "}
                with no trailing slash and that your host client uses{" "}
                <span className="font-mono text-[13px] text-white">Streamable HTTP</span> rather
                than legacy stdio-only configuration.
              </p>
            </div>
            <div>
              <h3 className="mb-1 font-sans text-[15.5px] font-medium text-white">
                ChatGPT returns an unauthorized connector error
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Ensure <span className="font-mono text-[13px] text-white">Developer Mode</span> is
                enabled under Connectors &rarr; Advanced, then remove and re-add the connector to
                refresh the session handshake.
              </p>
            </div>
          </div>

          <SectionHeading id="blocked-transactions">Blocked transactions</SectionHeading>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1 font-sans text-[15.5px] font-medium text-white">
                Why did execute_swap or nado_place_order get rejected?
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Any execution exceeding your remaining 24-hour USD spending cap, surpassing{" "}
                <span className="font-mono text-[13px] text-white">maxSlippageBps</span>, or
                targeting an unapproved contract address is blocked automatically before submission.
                Run <span className="font-mono text-[13px] text-white">agent_get_status</span> to
                inspect current headroom.
              </p>
            </div>
          </div>

          <SectionHeading id="limits-and-revocation">Limits and key revocation</SectionHeading>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1 font-sans text-[15.5px] font-medium text-white">
                How do I adjust caps or revoke my agent key immediately?
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Ask your AI client to run{" "}
                <span className="font-mono text-[13px] text-white">agent_update_limits</span> with{" "}
                <span className="font-mono text-[13px] text-white">action: &quot;pause&quot;</span>{" "}
                or <span className="font-mono text-[13px] text-white">&quot;revoke&quot;</span>.
                Revoking wipes the encrypted key in Supabase and immediately blocks execution.
              </p>
            </div>
          </div>
        </div>
      );
  }
}
