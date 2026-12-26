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
                                                             | Dedicated Agent Key
                                                             | (Daily Cap + Allowlist)
                                                             v
                                                  +----------------------+
                                                  | Ink Chain (57073)    |
                                                  | Nado / KyberSwap /   |
                                                  | EVM Settlement       |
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
            exposes wallet telemetry, live technical and fundamental market intelligence, automated
            grid strategies, bounded execution, and collateral withdrawals over{" "}
            <span className="font-mono text-[13.5px] text-white">Streamable HTTP</span> so MCP
            clients including <span className="text-white">Claude</span>,{" "}
            <span className="text-white">ChatGPT</span>, and{" "}
            <span className="text-white">Cursor</span> can trade directly from natural-language
            prompts.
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
            Smudge resolves this using a{" "}
            <strong className="font-medium text-white">
              user-generated dedicated agent wallet
            </strong>
            : you create a fresh burner wallet yourself, fund it only with working trading capital,
            and give your AI client strictly bounded execution power enforced below the LLM layer.
          </p>

          <SectionHeading id="architecture">High-level architecture</SectionHeading>
          <p className="mb-3 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Every tool call passes through policy validation before reaching Nado Gateway or the{" "}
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
            Click <span className="font-mono text-[13px] text-white">Connect MCP</span> on{" "}
            <span className="font-mono text-[13px] text-white">smudgemcp.xyz</span> to get your own
            private isolated Streamable HTTP connector URL:
          </p>

          <div className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.1] bg-[#07080D] px-4 py-3">
            <code className="break-all font-mono text-[13.5px] text-[#B3C7FF]">
              https://smudgemcp.xyz/mcp?k=&lt;YOUR_PRIVATE_KEY&gt;
            </code>
            <CopyButton text="https://smudgemcp.xyz/mcp" label="Copy Base URL" />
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
            code="Connect my dedicated Ink trading wallet 0x<DEDICATED_BURNER_PRIVATE_KEY> using agent_connect_wallet with a $500 daily cap, $150 per-tx cap, and 50 bps max slippage."
          />
          <CodeBlock
            title="2. Inspect live TA, FA, orderbooks & Nado markets"
            language="text"
            code="Run market_get_analysis on ETH-PERP (5m chart), check my agent balances, and inspect my Nado positions."
          />
          <CodeBlock
            title="3. Check grid compatibility or route a swap"
            language="text"
            code="Run grid_check_compatibility on ETH-PERP using the 5m timeframe, or swap 10 USDT0 into wSPYx via execute_swap."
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
            that agent wallet as your hard ceiling. Any occasional{" "}
            <span className="font-mono text-white">$SMUDGE</span> drops to active users are sent
            directly to that connected agent wallet on Ink Chain; never connect your primary wallet
            or interact with third-party claim sites.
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
                "Create a fresh EVM wallet yourself and fund it with working ETH/USDT0 on Ink",
                "Self-custodied by you",
              ],
              [
                <span key="s2" className="font-mono text-white">2. Connect</span>,
                "Connect that dedicated key via agent_connect_wallet with hard USD spend limits",
                "AES-256-GCM encrypted in Supabase",
              ],
              [
                <span key="s3" className="font-mono text-white">3. Execute</span>,
                "Sign KyberSwap swaps, Nado orders, grids, and explicit withdrawals within policy",
                "Ephemeral in-memory decrypt per action",
              ],
              [
                <span key="s4" className="font-mono text-white">4. Revoke</span>,
                "Call agent_update_limits with action: revoke to wipe the stored key immediately",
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
              24-hour and per-transaction USD limits prevent cumulative overspend across trades and
              grids.
            </li>
            <li>
              <strong className="font-medium text-white">Protocol allowlists:</strong> Trading
              execution is restricted strictly to approved Ink Chain venues (
              <span className="font-mono text-[13px] text-white">Nado</span> and{" "}
              <span className="font-mono text-[13px] text-white">KyberSwap Ink v2</span>). Withdrawals
              and transfers require explicit user-stated amounts and destinations.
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
            Smudge exposes all <strong className="font-medium text-white">15 MCP tools</strong>{" "}
            partitioned across read-only telemetry, market analysis, session guardrails, Nado/DEX
            execution, automated grid trading, and fund withdrawals/transfers on{" "}
            <span className="font-mono text-[13.5px] text-white">Ink Chain (57073)</span>.
          </p>

          <DocTable
            headers={["Tool", "Tier", "State Change", "Summary"]}
            rows={[
              [
                <code key="t1" className="font-mono text-[12.5px] text-[#B3C7FF]">ink_get_balances</code>,
                "Read-only",
                "No",
                "Fetch ETH, USDG, USDT0, USDC, WETH, KBTC, and wSPYx balances on Ink.",
              ],
              [
                <code key="t2" className="font-mono text-[12.5px] text-[#B3C7FF]">nado_get_markets</code>,
                "Read-only",
                "No",
                "Return live mark prices, spreads, funding rates, and OI on Nado & xStocks.",
              ],
              [
                <code key="t2b" className="font-mono text-[12.5px] text-[#B3C7FF]">market_get_analysis</code>,
                "Read-only",
                "No",
                "OHLCV candles (1m-1d), EMA/RSI/ATR technicals, L2 book walls, and derivatives FA.",
              ],
              [
                <code key="t3" className="font-mono text-[12.5px] text-[#B3C7FF]">ink_get_positions</code>,
                "Read-only",
                "No",
                "Inspect open Nado perp/spot positions, entry prices, PnL, and subaccount status.",
              ],
              [
                <code key="t8" className="font-mono text-[12.5px] text-[#B3C7FF]">tx_status</code>,
                "Read-only",
                "No",
                "Verify Ink Chain transaction finality, gas spent, and explorer link.",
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
                "Read remaining daily cap, per-tx cap, approved contracts, pause state, and expiry.",
              ],
              [
                <code key="t5" className="font-mono text-[12.5px] text-[#B3C7FF]">agent_update_limits</code>,
                "Guardrails",
                "DB Store",
                "Update caps/protocols, pause/resume trading, or wipe the stored key immediately.",
              ],
              [
                <code key="t6" className="font-mono text-[12.5px] text-[#B3C7FF]">execute_swap</code>,
                "Execution",
                "On-chain",
                "Route spot token swaps through KyberSwap MetaAggregationRouterV2 on Ink.",
              ],
              [
                <code key="t7" className="font-mono text-[12.5px] text-[#B3C7FF]">nado_place_order</code>,
                "Execution",
                "EIP-712",
                "Place live EIP-712 signed market or limit orders on Nado ($100 min notional).",
              ],
              [
                <code key="g1" className="font-mono text-[12.5px] text-[#B3C7FF]">grid_check_compatibility</code>,
                "Grid Bot",
                "No",
                "Explicitly check 1m/5m/15m ranging regime & spread before grid deployment.",
              ],
              [
                <code key="g2" className="font-mono text-[12.5px] text-[#B3C7FF]">grid_deploy_bot</code>,
                "Grid Bot",
                "EIP-712",
                "Deploy customizable neutral/long/short Nado POST_ONLY limit ladders (blocks trends).",
              ],
              [
                <code key="g3" className="font-mono text-[12.5px] text-[#B3C7FF]">grid_cancel_orders</code>,
                "Grid Bot",
                "EIP-712",
                "Cancel all open grid/limit orders on a Nado market via CancellationProducts.",
              ],
              [
                <code key="w1" className="font-mono text-[12.5px] text-[#B3C7FF]">nado_withdraw</code>,
                "Transfers",
                "EIP-712",
                "Withdraw explicit amount or full Nado balance back to your Ink EVM or recipient wallet.",
              ],
              [
                <code key="w2" className="font-mono text-[12.5px] text-[#B3C7FF]">evm_transfer</code>,
                "Transfers",
                "On-chain",
                "Send explicit ETH or ERC-20 amount (or sendAll with auto gas reserve) to any EVM address.",
              ],
            ]}
          />

          <SectionHeading id="read-only-tools">
            Read-only &amp; market intelligence tools
          </SectionHeading>

          <SectionHeading id="ink_get_balances" level={3}>ink_get_balances</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Returns native <span className="font-mono text-[13px] text-white">ETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDT0</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDC</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDG</span>,{" "}
            <span className="font-mono text-[13px] text-white">WETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">KBTC</span>, and{" "}
            <span className="font-mono text-[13px] text-white">wSPYx</span> balances on chain{" "}
            <span className="font-mono text-[13px] text-white">57073</span>.
          </p>
          <CodeBlock
            title="ink_get_balances · Input & Response"
            language="json"
            code={`// Input (optional explicit address; defaults to connected agent wallet)
{
  "address": "0x54e9...6986"
}

// Response
{
  "chainId": 57073,
  "address": "0x54e9...6986",
  "balances": [
    { "symbol": "ETH", "amount": "0.025000", "usdValue": "40.15" },
    { "symbol": "USDT0", "amount": "150.0000", "usdValue": "150.00" }
  ]
}`}
          />

          <SectionHeading id="nado_get_markets" level={3}>nado_get_markets</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Queries live oracle mark prices, top bid/ask quotes, 1h/24h funding rates, and open
            interest across Nado crypto perps, spot tokens, and xStocks.
          </p>
          <CodeBlock
            title="nado_get_markets · Input & Response"
            language="json"
            code={`// Input
{
  "symbols": ["ETH-PERP", "wSPYx"]
}

// Response
{
  "chainId": 57073,
  "markets": [
    { "symbol": "ETH-PERP", "oraclePriceUsd": "1585.20", "fundingRate1h": "0.0000125", "openInterestUsd": "18420500.00" },
    { "symbol": "wSPYx", "oraclePriceUsd": "594.10", "fundingRate1h": "0", "openInterestUsd": null }
  ]
}`}
          />

          <SectionHeading id="market_get_analysis" level={3}>market_get_analysis</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Fetches live OHLCV candlestick series (1m, 5m, 15m, 1h, 4h, 1d), pre-computed technical
            indicators (EMA 9/21/50, RSI 14, ATR 14, trend bias, volume trend), multi-level L2
            orderbook liquidity walls (including Nado execution book depth), and derivatives
            fundamentals (24h volume, OI, funding history, and premium).
          </p>
          <CodeBlock
            title="market_get_analysis · Input & Response"
            language="json"
            code={`// Input
{
  "symbol": "ETH-PERP",
  "interval": "5m",
  "candleLimit": 48,
  "depthLevels": 12
}

// Response
{
  "chainId": 57073,
  "technicalAnalysis": {
    "interval": "5m",
    "trendBias": "bullish",
    "ema9": 1584.12,
    "ema21": 1580.40,
    "rsi14": 54.8
  },
  "fundamentalsAndDerivatives": {
    "openInterestUsd": 782000000,
    "fundingAnnualizedPct": 10.95
  },
  "liquidityAndOrderbooks": {
    "deepMarketOrderbook": { "spreadBps": 0.64 },
    "nadoExecutionOrderbook": { "productId": 4, "spreadBps": 0.63 }
  }
}`}
          />

          <SectionHeading id="ink_get_positions" level={3}>ink_get_positions</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Lists active Nado perpetual/spot positions, entry prices, unrealized PnL, and{" "}
            <span className="font-mono text-[13px] text-white">subaccountExists</span> status.
          </p>
          <CodeBlock
            title="ink_get_positions · Input & Response"
            language="json"
            code={`// Input
{}

// Response
{
  "chainId": 57073,
  "subaccountExists": true,
  "positions": [
    {
      "market": "ETH-PERP",
      "side": "long",
      "size": "0.1000",
      "entryPriceUsd": "1580.00",
      "unrealizedPnlUsd": "1.20"
    }
  ]
}`}
          />

          <SectionHeading id="tx_status" level={3}>tx_status</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Polls settlement status on Ink Chain (<span className="font-mono text-white">57073</span>)
            and returns block finality, gas cost, and Ink Explorer link.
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

          <SectionHeading id="guardrail-tools">Wallet &amp; guardrail tools</SectionHeading>

          <SectionHeading id="agent_connect_wallet" level={3}>agent_connect_wallet</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Encrypts and binds a fresh, user-generated dedicated burner wallet key with strict spend
            caps in Supabase. Never pass your primary wallet key.
          </p>
          <CodeBlock
            title="agent_connect_wallet · Input & Response"
            language="json"
            code={`// Input
{
  "privateKey": "0x<DEDICATED_BURNER_PRIVATE_KEY>",
  "dailyCapUsd": 500,
  "perTxCapUsd": 150,
  "maxSlippageBps": 50
}

// Response
{
  "ok": true,
  "status": "active",
  "agentWalletAddress": "0x54e9...6986",
  "dailyCapUsd": 500
}`}
          />

          <SectionHeading id="agent_get_status" level={3}>agent_get_status</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Inspects the connected dedicated wallet policy, remaining daily cap, and expiry time.
          </p>
          <CodeBlock
            title="agent_get_status · Input & Response"
            language="json"
            code={`// Input
{}

// Response
{
  "status": "active",
  "agentWalletAddress": "0x54e9...6986",
  "dailyCapUsd": 500,
  "remainingDailyUsd": 380,
  "perTxCapUsd": 150,
  "maxSlippageBps": 50,
  "allowedProtocols": ["nado", "xstocks", "dex"]
}`}
          />

          <SectionHeading id="agent_update_limits" level={3}>agent_update_limits</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Modifies caps or allowed protocols, pauses or resumes trading, or revokes and wipes the
            stored agent key.
          </p>
          <CodeBlock
            title="agent_update_limits · Input & Response"
            language="json"
            code={`// Input
{
  "action": "update", // "update" | "pause" | "resume" | "revoke"
  "dailyCapUsd": 300,
  "perTxCapUsd": 150,
  "maxSlippageBps": 50
}

// Response
{
  "ok": true,
  "action": "update",
  "status": "active",
  "dailyCapUsd": 300
}`}
          />

          <SectionHeading id="execution-tools">
            Trading, grid &amp; transfer tools
          </SectionHeading>

          <SectionHeading id="execute_swap" level={3}>execute_swap</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Routes live spot swaps across{" "}
            <span className="font-mono text-[13px] text-white">ETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">WETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDT0</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDC</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDG</span>,{" "}
            <span className="font-mono text-[13px] text-white">KBTC</span>, and{" "}
            <span className="font-mono text-[13px] text-white">wSPYx</span> through KyberSwap
            MetaAggregationRouterV2 on Ink Chain with automatic ERC-20 approval handling.
          </p>
          <CodeBlock
            title="execute_swap · Input & Response"
            language="json"
            code={`// Input
{
  "tokenIn": "USDT0",
  "tokenOut": "wSPYx",
  "amountIn": 25,
  "maxSlippageBps": 50
}

// Response
{
  "status": "submitted",
  "route": "kyberswap-ink-v2",
  "txHash": "0x9c4e...31b8",
  "expectedOut": "0.0421"
}`}
          />

          <SectionHeading id="nado_place_order" level={3}>nado_place_order</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Signs an off-chain EIP-712 Nado order payload (<span className="font-mono text-[13px] text-white">FOK</span>{" "}
            for market orders, <span className="font-mono text-[13px] text-white">DEFAULT</span> /{" "}
            <span className="font-mono text-[13px] text-white">POST_ONLY</span> for limit orders)
            and submits directly to Nado Gateway. Requires an initialized Nado subaccount on{" "}
            <span className="font-mono text-[13px] text-white">app.nado.xyz</span> and meets
            Nado&apos;s $100 minimum order notional.
          </p>
          <CodeBlock
            title="nado_place_order · Input & Response"
            language="json"
            code={`// Input
{
  "symbol": "ETH-PERP",
  "side": "buy",
  "type": "limit",
  "size": 0.07,
  "limitPrice": 1580
}

// Response
{
  "venue": "Nado",
  "status": "open",
  "productId": 4,
  "notionalUsd": "110.60",
  "orderDigest": "0x41da...77f0"
}`}
          />

          <SectionHeading id="grid_check_compatibility" level={3}>
            grid_check_compatibility
          </SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Explicit pre-trade check that evaluates short-term ranging charts (1m, 5m, or 15m) and
            orderbook spread to verify whether a market is ranging or trending before deploying a
            grid.
          </p>
          <CodeBlock
            title="grid_check_compatibility · Input & Response"
            language="json"
            code={`// Input
{
  "symbol": "ETH-PERP",
  "interval": "5m",
  "gridCount": 4
}

// Response
{
  "compatible": true,
  "regime": "ranging",
  "compatibilityScore": 90,
  "recommendedConfig": {
    "mode": "neutral",
    "lowerPriceUsd": 1565.0,
    "upperPriceUsd": 1605.0,
    "minPerOrderNotionalUsd": 100
  }
}`}
          />

          <SectionHeading id="grid_deploy_bot" level={3}>grid_deploy_bot</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Deploys a customizable Nado maker limit grid (<span className="font-mono text-[13px] text-white">neutral</span>,{" "}
            <span className="font-mono text-[13px] text-white">long</span>, or{" "}
            <span className="font-mono text-[13px] text-white">short</span>). Always runs{" "}
            <span className="font-mono text-[13px] text-white">grid_check_compatibility</span>{" "}
            first and blocks trending or illiquid regimes unless overridden.
          </p>
          <CodeBlock
            title="grid_deploy_bot · Input & Response"
            language="json"
            code={`// Input
{
  "symbol": "ETH-PERP",
  "interval": "5m",
  "mode": "neutral",
  "lowerPrice": 1565,
  "upperPrice": 1605,
  "gridCount": 4,
  "notionalPerOrderUsd": 105,
  "postOnly": true
}

// Response
{
  "venue": "Nado",
  "placedCount": 4,
  "failedCount": 0,
  "rungs": [
    { "level": 1, "side": "buy", "limitPriceUsd": 1565, "orderDigest": "0x..." }
  ]
}`}
          />

          <SectionHeading id="grid_cancel_orders" level={3}>grid_cancel_orders</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Signs Nado EIP-712 <span className="font-mono text-[13px] text-white">CancellationProducts</span>{" "}
            to cancel all open grid and limit orders on a market.
          </p>
          <CodeBlock
            title="grid_cancel_orders · Input & Response"
            language="json"
            code={`// Input
{
  "symbol": "ETH-PERP"
}

// Response
{
  "venue": "Nado",
  "status": "cancelled",
  "productId": 4
}`}
          />

          <SectionHeading id="nado_withdraw" level={3}>nado_withdraw</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Withdraws an explicit token amount or full withdrawable balance (<span className="font-mono text-[13px] text-white">withdrawAll: true</span>)
            from Nado back to your Ink EVM burner wallet, or directly to another explicit EVM
            address via <span className="font-mono text-[13px] text-white">withdraw_collateral_v2</span>.
          </p>
          <CodeBlock
            title="nado_withdraw · Input & Response"
            language="json"
            code={`// Input
{
  "asset": "USDT0",
  "withdrawAll": true,
  "recipientAddress": "0xYourMainEvmAddress"
}

// Response
{
  "venue": "Nado",
  "method": "withdraw_collateral_v2",
  "status": "submitted_onchain_settlement",
  "amount": "5.962436",
  "destinationAddress": "0xYourMainEvmAddress"
}`}
          />

          <SectionHeading id="evm_transfer" level={3}>evm_transfer</SectionHeading>
          <p className="font-sans text-[14px] leading-[1.65] text-[#C8CFE8]">
            Sends native ETH or any Ink Chain ERC-20 token (explicit amount or{" "}
            <span className="font-mono text-[13px] text-white">sendAll: true</span> with automatic
            gas reserve) from your connected burner EVM wallet to any destination EVM address.
          </p>
          <CodeBlock
            title="evm_transfer · Input & Response"
            language="json"
            code={`// Input
{
  "asset": "ETH",
  "toAddress": "0xYourMainEvmAddress",
  "sendAll": true
}

// Response
{
  "chainId": 57073,
  "status": "submitted",
  "asset": "ETH",
  "toAddress": "0xYourMainEvmAddress",
  "txHash": "0x...",
  "explorerUrl": "https://explorer.inkonchain.com/tx/0x..."
}`}
          />
        </div>
      );

    case "networks":
      return (
        <div>
          <SectionHeading id="ink-chain">Ink Chain (57073)</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Smudge executes exclusively on Ink Chain mainnet (
            <span className="font-mono text-white">57073</span>), an OP Stack Layer 2 settled to
            Ethereum.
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
            Smudge integrates Nado spot, perp, and tokenized equity markets directly via{" "}
            <span className="font-mono text-[13px] text-white">nado_get_markets</span>,{" "}
            <span className="font-mono text-[13px] text-white">nado_place_order</span>,{" "}
            <span className="font-mono text-[13px] text-white">grid_deploy_bot</span>, and{" "}
            <span className="font-mono text-[13px] text-white">nado_withdraw</span>. Fund your
            burner wallet on <span className="font-mono text-[13px] text-white">https://app.nado.xyz</span>{" "}
            once to initialize your subaccount before placing Nado orders (Nado enforces a $100
            minimum order notional).
          </p>

          <SectionHeading id="xstocks-protocol">
            xStocks &amp; Ink DEX routing
          </SectionHeading>
          <p className="font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Tokenized equity markets (<span className="font-mono text-[13px] text-white">wSPYx</span>,{" "}
            <span className="font-mono text-[13px] text-white">wNVDAx</span>,{" "}
            <span className="font-mono text-[13px] text-white">wTSLAx</span>,{" "}
            <span className="font-mono text-[13px] text-white">wGOOGLx</span>,{" "}
            <span className="font-mono text-[13px] text-white">wMETAx</span>,{" "}
            <span className="font-mono text-[13px] text-white">wQQQx</span>,{" "}
            <span className="font-mono text-[13px] text-white">MSTR-PERP</span>) trade on Nado,
            while on-chain swaps across <span className="font-mono text-[13px] text-white">ETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">WETH</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDT0</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDC</span>,{" "}
            <span className="font-mono text-[13px] text-white">USDG</span>,{" "}
            <span className="font-mono text-[13px] text-white">KBTC</span>, and{" "}
            <span className="font-mono text-[13px] text-white">wSPYx</span> execute through KyberSwap
            Ink v2 via <span className="font-mono text-[13px] text-white">execute_swap</span> with
            no $100 minimum.
          </p>
        </div>
      );

    case "token":
      return (
        <div>
          <SectionHeading id="utility-model">Utility &amp; access tiers</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Connecting the Smudge MCP server and running all core read, market intelligence, swap,
            order, grid, and transfer workflows on{" "}
            <span className="font-mono text-white">Ink Chain (57073)</span> is free. You pay only
            standard Ink network gas and underlying venue/protocol fees.
          </p>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            <span className="font-mono text-[13.5px] text-white">$SMUDGE</span> is the ecosystem
            token on <span className="font-mono text-white">Ink Chain (57073)</span>.{" "}
            <strong className="font-medium text-white">
              Holding at least 100,000 $SMUDGE (100k $SMUDGE)
            </strong>{" "}
            unlocks curated strategy &amp; non-custodial copy-trading capabilities on Ink Chain:
          </p>
          <ul className="mb-5 list-disc space-y-2 pl-5 font-sans text-[14.5px] leading-[1.65] text-[#C8CFE8]">
            <li>
              <strong className="font-medium text-white">
                Curated Trading Strategies (100k $SMUDGE min):
              </strong>{" "}
              Access vetted strategy presets and automated execution playbooks built for Ink Chain
              markets.
            </li>
            <li>
              <strong className="font-medium text-white">
                Non-Custodial Copy Trading (100k $SMUDGE min):
              </strong>{" "}
              Mirror top curated Ink Chain traders directly from your scoped burner wallet while
              keeping your hard daily USD caps and instant revocation active.
            </li>
            <li>
              <strong className="font-medium text-white">Ecosystem Perks:</strong> Higher MCP rate
              limits and priority execution routing during peak Ink block demand.
            </li>
          </ul>

          <SectionHeading id="swap-fee-burn">Swap fees &amp; 100% auto-burn</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            Every swap transaction executed to buy <span className="font-mono text-white">$SMUDGE</span>{" "}
            applies a <span className="font-mono text-white">1%</span> base swap fee alongside a{" "}
            <span className="font-mono text-white">0.5%</span> hook fee.{" "}
            <strong className="font-medium text-white">
              100% of all collected hook fees are routed directly to burn $SMUDGE
            </strong>
            , permanently removing tokens from circulation as trading volume scales.
          </p>
          <DocTable
            headers={["Component", "Rate", "Destination / Behavior"]}
            rows={[
              [
                <span key="base" className="font-medium text-white">Base Swap Fee</span>,
                <code key="base-r" className="font-mono text-[#B3C7FF]">1.00%</code>,
                "Standard pool fee applied on $SMUDGE swap transactions.",
              ],
              [
                <span key="hook" className="font-medium text-white">Hook Fee</span>,
                <code key="hook-r" className="font-mono text-[#B3C7FF]">0.50%</code>,
                "Protocol hook surcharge collected on every $SMUDGE swap.",
              ],
              [
                <span key="burn" className="font-medium text-white">Hook Fee Burn Allocation</span>,
                <code key="burn-r" className="font-mono text-[#B3C7FF]">100%</code>,
                "100% of the 0.5% hook fee automatically buys and permanently burns $SMUDGE on-chain.",
              ],
            ]}
          />

          <SectionHeading id="agent-wallet-airdrops">Active MCP user airdrops</SectionHeading>
          <p className="mb-4 font-sans text-[14.5px] leading-[1.7] text-[#C8CFE8]">
            We may distribute occasional <span className="font-mono text-white">$SMUDGE</span>{" "}
            airdrops of any amount directly to active Smudge MCP users&apos; connected{" "}
            <span className="font-mono text-white">agent wallet</span> addresses on{" "}
            <span className="font-mono text-white">Ink Chain (57073)</span>. Distributions are
            unannounced, discretionary, and sent directly on-chain without any claim form or
            external signature required.
          </p>
          <Callout type="info" title="Direct to your agent wallet (no claim links)">
            If you receive an ecosystem airdrop, tokens arrive directly at the dedicated{" "}
            <span className="font-mono text-white">agentWalletAddress</span> you used with Smudge
            MCP. You can inspect or sweep them anytime using{" "}
            <span className="font-mono text-white">ink_get_balances</span> and{" "}
            <span className="font-mono text-white">evm_transfer</span>. Never sign external airdrop
            claim pages.
          </Callout>

          <SectionHeading id="contract-address">Official Contract Address</SectionHeading>
          <div className="my-4 rounded-xl border border-white/[0.1] bg-[#07080D] p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-[#7D86A4]">
              <span>Ink Chain (57073) Official CA</span>
              <span className="text-emerald-300">Live</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <code className="break-all font-mono text-[13.5px] text-[#E6ECFF]">
                0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8
              </code>
              <CopyButton text="0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8" />
            </div>
            <p className="mt-2.5 font-mono text-[12px] text-[#8E96B3]">
              Trade / view live on Hookit:{" "}
              <a
                href="https://www.hookit.fun/token/0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8"
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-[#B3C7FF] underline decoration-white/20 underline-offset-4 hover:text-white"
              >
                https://www.hookit.fun/token/0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8
              </a>
            </p>
            <p className="mt-1.5 font-mono text-[12px] text-[#8E96B3]">
              Required balance for curated strategies &amp; copy trading: 100,000 $SMUDGE
            </p>
          </div>

          <SectionHeading id="fake-token-warning">Stay safe from fake tokens</SectionHeading>
          <Callout type="warning" title="Beware of fake $SMUDGE tokens and scams">
            The only official <span className="font-mono text-white">$SMUDGE</span> Contract Address
            on <span className="font-mono text-white">Ink Chain (57073)</span> is{" "}
            <span className="break-all font-mono text-white">
              0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8
            </span>
            . Stay away from any fake tokens, spoofed tickers, unofficial pools, airdrop claim
            links, or impersonator accounts on Ink or any other chain claiming to be{" "}
            <span className="font-mono text-white">$SMUDGE</span>. Always verify against{" "}
            <span className="font-mono text-white">smudgemcp.xyz/docs</span> and our official X
            account (<span className="font-mono text-white">https://x.com/smudgemcp</span>).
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
                with no trailing slash, authentication is set to{" "}
                <span className="font-mono text-[13px] text-white">None</span>, and your host client
                uses <span className="font-mono text-[13px] text-white">Streamable HTTP</span>.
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
                Why did nado_place_order or grid_deploy_bot fail?
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Check three requirements: (1) your burner wallet must first deposit collateral on{" "}
                <span className="font-mono text-[13px] text-white">https://app.nado.xyz</span> to
                initialize a Nado margin account, (2) Nado enforces a{" "}
                <span className="font-mono text-[13px] text-white">$100</span> minimum notional per
                order, so set your per-tx cap above $100 via{" "}
                <span className="font-mono text-[13px] text-white">agent_update_limits</span>, and
                (3) <span className="font-mono text-[13px] text-white">grid_deploy_bot</span> blocks
                strongly trending or illiquid markets automatically unless overridden.
              </p>
            </div>
            <div>
              <h3 className="mb-1 font-sans text-[15.5px] font-medium text-white">
                Why did execute_swap reject on an older connected wallet session?
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Run <span className="font-mono text-[13px] text-white">agent_update_limits</span>{" "}
                with <span className="font-mono text-[13px] text-white">action: &quot;update&quot;</span>{" "}
                and <span className="font-mono text-[13px] text-white">allowedProtocols: [&quot;nado&quot;, &quot;xstocks&quot;, &quot;dex&quot;]</span>{" "}
                to refresh your allowlist to the live KyberSwap Ink v2 router.
              </p>
            </div>
          </div>

          <SectionHeading id="limits-and-revocation">Limits and key revocation</SectionHeading>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1 font-sans text-[15.5px] font-medium text-white">
                How do I withdraw funds back to my main wallet or revoke access?
              </h3>
              <p className="font-sans text-[14px] leading-[1.65] text-[#B9C1DC]">
                Use <span className="font-mono text-[13px] text-white">nado_withdraw</span> with{" "}
                <span className="font-mono text-[13px] text-white">withdrawAll: true</span> to pull
                collateral back from Nado, then run{" "}
                <span className="font-mono text-[13px] text-white">evm_transfer</span> with{" "}
                <span className="font-mono text-[13px] text-white">sendAll: true</span> to sweep
                tokens and ETH to your main address. Call{" "}
                <span className="font-mono text-[13px] text-white">agent_update_limits</span> with{" "}
                <span className="font-mono text-[13px] text-white">action: &quot;revoke&quot;</span>{" "}
                to wipe the stored key immediately.
              </p>
            </div>
          </div>
        </div>
      );
  }
}
