import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPROVED_INK_CONTRACTS } from "../src/config/ink.js";
import { InMemoryGuardrailStore, setGuardrailStoreForTesting } from "../src/db/guardrails.js";
import { buildApp } from "../src/index.js";
import { encryptPrivateKey } from "../src/security/crypto.js";

function parseMcpResponseBody(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  // Handle text/event-stream SSE lines
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim())
    .filter(Boolean);
  const last = dataLines[dataLines.length - 1] ?? "{}";
  return JSON.parse(last) as Record<string, unknown>;
}

describe("MCP Streamable HTTP server", () => {
  let baseUrl = "";
  let closeServer: () => Promise<void>;
  const mainOwner = privateKeyToAccount(generatePrivateKey());

  beforeAll(async () => {
    const store = new InMemoryGuardrailStore(false);
    const agentPriv = generatePrivateKey();
    const agent = privateKeyToAccount(agentPriv);
    const now = new Date();
    store.seedCustomSession({
      id: randomUUID(),
      main_wallet_address: mainOwner.address,
      agent_wallet_address: agent.address,
      encrypted_agent_private_key: encryptPrivateKey(agentPriv),
      status: "active",
      daily_cap_usd: 500,
      per_tx_cap_usd: 250,
      daily_spent_usd: 0,
      spend_window_reset_at: new Date(now.getTime() + 86_400_000).toISOString(),
      max_slippage_bps: 50,
      allowed_contracts: [
        APPROVED_INK_CONTRACTS.DEX_ROUTER,
        APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER,
      ],
      allowed_protocols: ["dex", "nado", "xstocks"],
      expires_at: new Date(now.getTime() + 86_400_000).toISOString(),
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
    setGuardrailStoreForTesting(store);

    const app = buildApp();
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () => new Promise<void>((resolve) => server.close(() => resolve()));
  });

  afterAll(async () => {
    await closeServer?.();
  });

  it("responds healthy, initializes Streamable HTTP session, lists 8 tools, and enforces revoke", async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; chainId: number };
    expect(health.ok).toBe(true);
    expect(health.chainId).toBe(57073);

    const initRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "vitest-client", version: "1.0.0" },
        },
      }),
    });
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get("mcp-session-id");
    expect(sessionId).toBeTruthy();

    await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId!,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });

    const listRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId!,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    const listBody = parseMcpResponseBody(await listRes.text()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const toolNames = (listBody.result?.tools ?? []).map((t) => t.name).sort();
    expect(toolNames).toEqual([
      "agent_connect_wallet",
      "agent_get_status",
      "agent_update_limits",
      "evm_transfer",
      "execute_swap",
      "grid_cancel_orders",
      "grid_check_compatibility",
      "grid_deploy_bot",
      "ink_get_balances",
      "ink_get_positions",
      "market_get_analysis",
      "nado_get_markets",
      "nado_place_order",
      "nado_withdraw",
      "tx_status",
    ]);

    // Execute swap within guardrails
    const swapRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId!,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "execute_swap",
          arguments: { tokenIn: "USDG", tokenOut: "wSPYx", amountIn: 100, maxSlippageBps: 40 },
        },
      }),
    });
    const swapBody = parseMcpResponseBody(await swapRes.text()) as {
      result?: { isError?: boolean; content?: Array<{ text: string }> };
    };
    expect(swapBody.result?.isError, JSON.stringify(swapBody)).not.toBe(true);

    // Revoke dedicated agent wallet directly via agent_update_limits
    const revokeReqRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId!,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "agent_update_limits",
          arguments: { action: "revoke" },
        },
      }),
    });
    const revokeReqBody = parseMcpResponseBody(await revokeReqRes.text()) as {
      result?: { isError?: boolean; content?: Array<{ text: string }> };
    };
    expect(revokeReqBody.result?.isError).not.toBe(true);
    const revokePayload = JSON.parse(revokeReqBody.result?.content?.[0]?.text ?? "{}") as {
      status: string;
    };
    expect(revokePayload.status).toBe("revoked");

    // Subsequent execution must now be blocked
    const blockedSwapRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId!,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "execute_swap",
          arguments: { tokenIn: "USDG", tokenOut: "wSPYx", amountIn: 50 },
        },
      }),
    });
    const blockedBody = parseMcpResponseBody(await blockedSwapRes.text()) as {
      result?: { isError?: boolean; content?: Array<{ text: string }> };
    };
    expect(blockedBody.result?.isError).toBe(true);
    const errJson = JSON.parse(blockedBody.result?.content?.[0]?.text ?? "{}") as { code: string };
    expect(errJson.code).toBe("GUARDRAIL_SESSION_INACTIVE");
  });

  it("blocks nado_place_order with GUARDRAIL_NADO_NO_SUBACCOUNT when subaccountExists is false without consuming spend cap", async () => {
    const store = new InMemoryGuardrailStore(false);
    const agentPriv = generatePrivateKey();
    const agent = privateKeyToAccount(agentPriv);
    const now = new Date();
    store.seedCustomSession({
      id: randomUUID(),
      main_wallet_address: agent.address,
      agent_wallet_address: agent.address,
      encrypted_agent_private_key: encryptPrivateKey(agentPriv),
      status: "active",
      daily_cap_usd: 500,
      per_tx_cap_usd: 250,
      daily_spent_usd: 0,
      spend_window_reset_at: new Date(now.getTime() + 86_400_000).toISOString(),
      max_slippage_bps: 50,
      allowed_contracts: [
        APPROVED_INK_CONTRACTS.DEX_ROUTER,
        APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER,
      ],
      allowed_protocols: ["dex", "nado", "xstocks"],
      expires_at: new Date(now.getTime() + 86_400_000).toISOString(),
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
    setGuardrailStoreForTesting(store);

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("type=subaccount_info")) {
        return new Response(JSON.stringify({ status: "success", data: { exists: false } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const initRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vitest-nado-precheck", version: "1.0.0" },
          },
        }),
      });
      const sessionId = initRes.headers.get("mcp-session-id")!;

      const orderRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "mcp-session-id": sessionId,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "nado_place_order",
            arguments: { symbol: "ETH-PERP", side: "buy", type: "limit", size: 0.1, limitPrice: 2500 },
          },
        }),
      });
      const orderBody = parseMcpResponseBody(await orderRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(orderBody.result?.isError).toBe(true);
      const errJson = JSON.parse(orderBody.result?.content?.[0]?.text ?? "{}") as {
        code: string;
        message: string;
      };
      expect(errJson.code).toBe("GUARDRAIL_NADO_NO_SUBACCOUNT");
      expect(errJson.message).toContain("No Nado margin account found yet");

      const statusRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "mcp-session-id": sessionId,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "agent_get_status",
            arguments: {},
          },
        }),
      });
      const statusBody = parseMcpResponseBody(await statusRes.text()) as {
        result?: { content?: Array<{ text: string }> };
      };
      const statusJson = JSON.parse(statusBody.result?.content?.[0]?.text ?? "{}") as {
        dailySpentUsd: number;
      };
      expect(statusJson.dailySpentUsd).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("validates Nado min_size and signs EIP-712 Nado place_order payloads when subaccount exists", async () => {
    const store = new InMemoryGuardrailStore(false);
    const agentPriv = generatePrivateKey();
    const agent = privateKeyToAccount(agentPriv);
    const now = new Date();
    store.seedCustomSession({
      id: randomUUID(),
      main_wallet_address: agent.address,
      agent_wallet_address: agent.address,
      encrypted_agent_private_key: encryptPrivateKey(agentPriv),
      status: "active",
      daily_cap_usd: 500,
      per_tx_cap_usd: 250,
      daily_spent_usd: 0,
      spend_window_reset_at: new Date(now.getTime() + 86_400_000).toISOString(),
      max_slippage_bps: 50,
      allowed_contracts: [
        APPROVED_INK_CONTRACTS.DEX_ROUTER,
        APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER,
      ],
      allowed_protocols: ["dex", "nado", "xstocks"],
      expires_at: new Date(now.getTime() + 86_400_000).toISOString(),
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
    setGuardrailStoreForTesting(store);

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("type=subaccount_info")) {
        return new Response(JSON.stringify({ status: "success", data: { exists: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/symbols")) {
        return new Response(
          JSON.stringify([
            {
              type: "perp",
              product_id: 4,
              symbol: "ETH-PERP",
              trading_status: "live",
              price_increment_x18: "10000000000000000",
              size_increment: "1000000000000000",
              min_size: "100000000000000000000",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("type=all_products")) {
        return new Response(
          JSON.stringify({
            status: "success",
            data: { perp_products: [{ product_id: 4, oracle_price_x18: "2000000000000000000000" }] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const initRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 20,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vitest-nado-eip712", version: "1.0.0" },
          },
        }),
      });
      const sessionId = initRes.headers.get("mcp-session-id")!;

      // Under $100 min notional -> blocked before cap consumption
      const smallRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "mcp-session-id": sessionId,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 21,
          method: "tools/call",
          params: {
            name: "nado_place_order",
            arguments: { symbol: "ETH-PERP", side: "buy", type: "limit", size: 0.01, limitPrice: 2000 },
          },
        }),
      });
      const smallBody = parseMcpResponseBody(await smallRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(smallBody.result?.isError).toBe(true);
      const smallErr = JSON.parse(smallBody.result?.content?.[0]?.text ?? "{}") as { code: string };
      expect(smallErr.code).toBe("GUARDRAIL_NADO_MIN_SIZE");

      // Valid $160 order -> succeeds with EIP-712 digest
      const okRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "mcp-session-id": sessionId,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 22,
          method: "tools/call",
          params: {
            name: "nado_place_order",
            arguments: { symbol: "ETH-PERP", side: "buy", type: "limit", size: 0.08, limitPrice: 2000 },
          },
        }),
      });
      const okBody = parseMcpResponseBody(await okRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(okBody.result?.isError, JSON.stringify(okBody)).not.toBe(true);
      const okPayload = JSON.parse(okBody.result?.content?.[0]?.text ?? "{}") as {
        venue: string;
        productId: number;
        orderDigest: string;
        notionalUsd: string;
      };
      expect(okPayload.venue).toBe("Nado");
      expect(okPayload.productId).toBe(4);
      expect(okPayload.orderDigest).toMatch(/^0x[0-9a-f]{64}$/);
      expect(okPayload.notionalUsd).toBe("160.00");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("computes TA candles, L2 orderbook liquidity, and derivatives FA in market_get_analysis", async () => {
    const realFetch = globalThis.fetch;
    const now = Date.now();
    const mockCandles = Array.from({ length: 65 }, (_, i) => {
      const base = 1550 + i * 2;
      return {
        t: now - (65 - i) * 3_600_000,
        T: now - (64 - i) * 3_600_000 - 1,
        s: "ETH",
        i: "1h",
        o: String(base),
        c: String(base + 1.5),
        h: String(base + 4),
        l: String(base - 2),
        v: String(10000 + i * 100),
        n: 400 + i,
      };
    });

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("hyperliquid.xyz/info")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { type?: string };
        if (body.type === "metaAndAssetCtxs") {
          return new Response(
            JSON.stringify([
              { universe: [{ name: "ETH", szDecimals: 4, maxLeverage: 25 }] },
              [
                {
                  funding: "0.0000125",
                  openInterest: "450000",
                  prevDayPx: "1600.0",
                  dayNtlVlm: "850000000.0",
                  premium: "-0.0002",
                  oraclePx: "1680.0",
                  markPx: "1679.6",
                  impactPxs: ["1679.5", "1679.7"],
                },
              ],
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (body.type === "candleSnapshot") {
          return new Response(JSON.stringify(mockCandles), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (body.type === "l2Book") {
          return new Response(
            JSON.stringify({
              coin: "ETH",
              time: now,
              levels: [
                [
                  { px: "1679.5", sz: "120", n: 10 },
                  { px: "1678.0", sz: "300", n: 22 },
                ],
                [
                  { px: "1679.7", sz: "90", n: 8 },
                  { px: "1681.0", sz: "250", n: 18 },
                ],
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (body.type === "fundingHistory") {
          return new Response(
            JSON.stringify([
              { coin: "ETH", fundingRate: "0.00001", premium: "-0.0002", time: now - 3_600_000 },
              { coin: "ETH", fundingRate: "0.0000125", premium: "-0.0002", time: now },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      if (url.includes("gateway.prod.nado.xyz")) {
        if (url.includes("/symbols")) {
          return new Response(
            JSON.stringify([
              { type: "perp", product_id: 4, symbol: "ETH-PERP", trading_status: "live" },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("type=all_products")) {
          return new Response(
            JSON.stringify({
              status: "success",
              data: { perp_products: [{ product_id: 4, oracle_price_x18: "1680000000000000000000" }] },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("type=market_liquidity")) {
          return new Response(
            JSON.stringify({
              status: "success",
              data: {
                product_id: 4,
                bids: [["1679500000000000000000", "25000000000000000000"]],
                asks: [["1679800000000000000000", "30000000000000000000"]],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const initRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 30,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vitest-market-analysis", version: "1.0.0" },
          },
        }),
      });
      const sessionId = initRes.headers.get("mcp-session-id")!;

      const res = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "mcp-session-id": sessionId,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 31,
          method: "tools/call",
          params: {
            name: "market_get_analysis",
            arguments: { symbol: "ETH-PERP", interval: "1h", candleLimit: 20, depthLevels: 5 },
          },
        }),
      });
      const body = parseMcpResponseBody(await res.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(body.result?.isError, JSON.stringify(body)).not.toBe(true);
      const payload = JSON.parse(body.result?.content?.[0]?.text ?? "{}") as {
        source: string;
        technicalAnalysis: { trendBias: string; ema9: number; rsi14: number; recentCandles: unknown[] };
        fundamentalsAndDerivatives: { openInterestUsd: number; dayNotionalVolumeUsd: number };
        liquidityAndOrderbooks: {
          deepMarketOrderbook: { largestBidWall: { price: number }; spreadBps: number };
          nadoExecutionOrderbook: { productId: number };
        };
      };
      expect(payload.source).toBe("smudge-market-intelligence");
      expect(payload.technicalAnalysis.trendBias).toBe("bullish");
      expect(payload.technicalAnalysis.ema9).toBeGreaterThan(1600);
      expect(payload.technicalAnalysis.rsi14).toBeGreaterThan(50);
      expect(payload.technicalAnalysis.recentCandles.length).toBe(20);
      expect(payload.fundamentalsAndDerivatives.openInterestUsd).toBeGreaterThan(100_000_000);
      expect(payload.fundamentalsAndDerivatives.dayNotionalVolumeUsd).toBe(850_000_000);
      expect(payload.liquidityAndOrderbooks.deepMarketOrderbook.largestBidWall.price).toBe(1678);
      expect(payload.liquidityAndOrderbooks.nadoExecutionOrderbook.productId).toBe(4);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("blocks grid_deploy_bot on trending markets and deploys customized grid rungs on ranging markets", async () => {
    const store = new InMemoryGuardrailStore(false);
    const agentPriv = generatePrivateKey();
    const agent = privateKeyToAccount(agentPriv);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    store.seedCustomSession({
      id: randomUUID(),
      main_wallet_address: agent.address,
      agent_wallet_address: agent.address,
      encrypted_agent_private_key: encryptPrivateKey(agentPriv),
      status: "active",
      daily_cap_usd: 1000,
      per_tx_cap_usd: 250,
      daily_spent_usd: 0,
      spend_window_reset_at: new Date(nowMs + 86_400_000).toISOString(),
      max_slippage_bps: 50,
      allowed_contracts: [
        APPROVED_INK_CONTRACTS.DEX_ROUTER,
        APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER,
      ],
      allowed_protocols: ["dex", "nado", "xstocks"],
      expires_at: new Date(nowMs + 86_400_000).toISOString(),
      created_at: nowIso,
      updated_at: nowIso,
    });
    setGuardrailStoreForTesting(store);

    let candleMode: "trending" | "ranging" = "trending";
    const realFetch = globalThis.fetch;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("hyperliquid.xyz/info")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { type?: string };
        if (body.type === "metaAndAssetCtxs") {
          return new Response(
            JSON.stringify([
              { universe: [{ name: "ETH", szDecimals: 4, maxLeverage: 25 }] },
              [{ funding: "0.00001", openInterest: "100000", prevDayPx: "1600", dayNtlVlm: "500000000", premium: "0", oraclePx: "1600", markPx: "1600" }],
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (body.type === "candleSnapshot") {
          const candles = Array.from({ length: 60 }, (_, i) => {
            const cPrice =
              candleMode === "trending"
                ? 1500 + i * 1.5
                : 1600 + Math.sin(i * 0.7) * 18;
            return {
              t: nowMs - (60 - i) * 300_000,
              T: nowMs - (59 - i) * 300_000 - 1,
              s: "ETH",
              i: "5m",
              o: String(cPrice - 1),
              c: String(cPrice),
              h: String(cPrice + 3),
              l: String(cPrice - 3),
              v: "5000",
              n: 120,
            };
          });
          return new Response(JSON.stringify(candles), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (body.type === "l2Book") {
          return new Response(
            JSON.stringify({
              coin: "ETH",
              time: nowMs,
              levels: [[{ px: "1599.9", sz: "50", n: 5 }], [{ px: "1600.1", sz: "50", n: 5 }]],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (body.type === "fundingHistory") {
          return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
        }
      }
      if (url.includes("gateway.prod.nado.xyz")) {
        if (url.includes("type=subaccount_info")) {
          return new Response(JSON.stringify({ status: "success", data: { exists: true } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/symbols")) {
          return new Response(
            JSON.stringify([
              {
                type: "perp",
                product_id: 4,
                symbol: "ETH-PERP",
                trading_status: "live",
                price_increment_x18: "10000000000000000",
                size_increment: "1000000000000000",
                min_size: "100000000000000000000",
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("type=all_products")) {
          return new Response(
            JSON.stringify({
              status: "success",
              data: { perp_products: [{ product_id: 4, oracle_price_x18: "1600000000000000000000" }] },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("type=market_liquidity")) {
          return new Response(
            JSON.stringify({
              status: "success",
              data: {
                product_id: 4,
                bids: [["1599900000000000000000", "20000000000000000000"]],
                asks: [["1600100000000000000000", "20000000000000000000"]],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const initRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 40,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vitest-grid-bot", version: "1.0.0" },
          },
        }),
      });
      const sessionId = initRes.headers.get("mcp-session-id")!;

      // 1. Trending market -> grid_check_compatibility says compatible=false & deploy is blocked
      const checkBadRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 41,
          method: "tools/call",
          params: { name: "grid_check_compatibility", arguments: { symbol: "ETH-PERP", interval: "5m" } },
        }),
      });
      const checkBadJson = JSON.parse(
        (parseMcpResponseBody(await checkBadRes.text()) as { result?: { content?: Array<{ text: string }> } })
          .result?.content?.[0]?.text ?? "{}"
      ) as { compatible: boolean; regime: string };
      expect(checkBadJson.compatible).toBe(false);
      expect(checkBadJson.regime).toBe("trending_up");

      const blockedDeployRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 42,
          method: "tools/call",
          params: { name: "grid_deploy_bot", arguments: { symbol: "ETH-PERP", interval: "5m", gridCount: 4 } },
        }),
      });
      const blockedDeployBody = parseMcpResponseBody(await blockedDeployRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(blockedDeployBody.result?.isError).toBe(true);
      const blockedErr = JSON.parse(blockedDeployBody.result?.content?.[0]?.text ?? "{}") as { code: string };
      expect(blockedErr.code).toBe("GUARDRAIL_GRID_INCOMPATIBLE");

      // 2. Switch to ranging chop -> compatibility passes & customized 4-rung neutral grid deploys + cancels
      candleMode = "ranging";
      const checkGoodRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 43,
          method: "tools/call",
          params: { name: "grid_check_compatibility", arguments: { symbol: "ETH-PERP", interval: "5m", gridCount: 4 } },
        }),
      });
      const checkGoodJson = JSON.parse(
        (parseMcpResponseBody(await checkGoodRes.text()) as { result?: { content?: Array<{ text: string }> } })
          .result?.content?.[0]?.text ?? "{}"
      ) as { compatible: boolean; regime: string };
      expect(checkGoodJson.compatible).toBe(true);
      expect(checkGoodJson.regime).toBe("ranging");

      const deployRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 44,
          method: "tools/call",
          params: {
            name: "grid_deploy_bot",
            arguments: {
              symbol: "ETH-PERP",
              interval: "5m",
              mode: "neutral",
              lowerPrice: 1580,
              upperPrice: 1620,
              gridCount: 4,
              notionalPerOrderUsd: 110,
              postOnly: true,
            },
          },
        }),
      });
      const deployBody = parseMcpResponseBody(await deployRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(deployBody.result?.isError, JSON.stringify(deployBody)).not.toBe(true);
      const deployJson = JSON.parse(deployBody.result?.content?.[0]?.text ?? "{}") as {
        placedCount: number;
        rungs: Array<{ side: string; orderDigest: string }>;
      };
      expect(deployJson.placedCount).toBe(4);
      expect(deployJson.rungs.some((r) => r.side === "buy")).toBe(true);
      expect(deployJson.rungs.some((r) => r.side === "sell")).toBe(true);

      const cancelRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 45,
          method: "tools/call",
          params: { name: "grid_cancel_orders", arguments: { symbol: "ETH-PERP" } },
        }),
      });
      const cancelJson = JSON.parse(
        (parseMcpResponseBody(await cancelRes.text()) as { result?: { content?: Array<{ text: string }> } })
          .result?.content?.[0]?.text ?? "{}"
      ) as { status: string; productId: number };
      expect(cancelJson.status).toBe("simulated_cancelled");
      expect(cancelJson.productId).toBe(4);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("withdraws all Nado balance back to EVM (or V2 recipient) and transfers EVM balances cleanly", async () => {
    const store = new InMemoryGuardrailStore(false);
    const agentPriv = generatePrivateKey();
    const agent = privateKeyToAccount(agentPriv);
    const otherAddr = privateKeyToAccount(generatePrivateKey()).address;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    store.seedCustomSession({
      id: randomUUID(),
      main_wallet_address: agent.address,
      agent_wallet_address: agent.address,
      encrypted_agent_private_key: encryptPrivateKey(agentPriv),
      status: "active",
      daily_cap_usd: 500,
      per_tx_cap_usd: 250,
      daily_spent_usd: 0,
      spend_window_reset_at: new Date(nowMs + 86_400_000).toISOString(),
      max_slippage_bps: 50,
      allowed_contracts: [
        APPROVED_INK_CONTRACTS.DEX_ROUTER,
        APPROVED_INK_CONTRACTS.NADO_ENDPOINT,
        APPROVED_INK_CONTRACTS.XSTOCKS_ROUTER,
      ],
      allowed_protocols: ["dex", "nado", "xstocks"],
      expires_at: new Date(nowMs + 86_400_000).toISOString(),
      created_at: nowIso,
      updated_at: nowIso,
    });
    setGuardrailStoreForTesting(store);

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("gateway.prod.nado.xyz")) {
        if (url.includes("type=subaccount_info")) {
          return new Response(JSON.stringify({ status: "success", data: { exists: true } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/symbols")) {
          return new Response(
            JSON.stringify([{ type: "spot", product_id: 0, symbol: "USDT0", trading_status: "not_tradable" }]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("type=all_products")) {
          return new Response(
            JSON.stringify({
              status: "success",
              data: {
                spot_products: [
                  {
                    product_id: 0,
                    config: {
                      token: "0x0200c29006150606b650577bbe7b6248f58470c1",
                      withdraw_fee_x18: "1000000000000000000",
                    },
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("type=nonces")) {
          return new Response(JSON.stringify({ status: "success", data: { tx_nonce: "7" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("type=max_withdrawable")) {
          return new Response(
            JSON.stringify({ status: "success", data: { max_withdrawable: "5962436306015006297" } }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const initRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 50,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vitest-withdraw-transfer", version: "1.0.0" },
          },
        }),
      });
      const sessionId = initRes.headers.get("mcp-session-id")!;

      // 1. Withdraw all USDT0 back to burner EVM address (6 decimals floored from 5.962436306e18)
      const wRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 51,
          method: "tools/call",
          params: { name: "nado_withdraw", arguments: { asset: "USDT0", withdrawAll: true } },
        }),
      });
      const wBody = parseMcpResponseBody(await wRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(wBody.result?.isError, JSON.stringify(wBody)).not.toBe(true);
      const wJson = JSON.parse(wBody.result?.content?.[0]?.text ?? "{}") as {
        method: string;
        amount: string;
        destinationAddress: string;
        nonce: string;
      };
      expect(wJson.method).toBe("withdraw_collateral");
      expect(wJson.amount).toBe("5.962436");
      expect(wJson.destinationAddress.toLowerCase()).toBe(agent.address.toLowerCase());
      expect(wJson.nonce).toBe("7");

      // 2. Withdraw explicit amount directly to another EVM address via withdraw_collateral_v2
      const w2Res = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 52,
          method: "tools/call",
          params: {
            name: "nado_withdraw",
            arguments: { asset: "USDT0", amount: 2.5, recipientAddress: otherAddr },
          },
        }),
      });
      const w2Json = JSON.parse(
        (parseMcpResponseBody(await w2Res.text()) as { result?: { content?: Array<{ text: string }> } })
          .result?.content?.[0]?.text ?? "{}"
      ) as { method: string; amount: string; destinationAddress: string };
      expect(w2Json.method).toBe("withdraw_collateral_v2");
      expect(w2Json.amount).toBe("2.5");
      expect(w2Json.destinationAddress.toLowerCase()).toBe(otherAddr.toLowerCase());

      // 3. Transfer from EVM wallet to another EVM address
      const tRes = await realFetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 53,
          method: "tools/call",
          params: {
            name: "evm_transfer",
            arguments: { asset: "USDT0", toAddress: otherAddr, amount: 5 },
          },
        }),
      });
      const tBody = parseMcpResponseBody(await tRes.text()) as {
        result?: { isError?: boolean; content?: Array<{ text: string }> };
      };
      expect(tBody.result?.isError, JSON.stringify(tBody)).not.toBe(true);
      const tJson = JSON.parse(tBody.result?.content?.[0]?.text ?? "{}") as {
        status: string;
        toAddress: string;
        txHash: string;
      };
      expect(tJson.status).toBe("simulated_transferred");
      expect(tJson.toAddress.toLowerCase()).toBe(otherAddr.toLowerCase());
      expect(tJson.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("isolates multiple public users via ?k= scoped connector URLs", async () => {
    setGuardrailStoreForTesting(new InMemoryGuardrailStore(false));
    const alicePriv = generatePrivateKey();
    const bobPriv = generatePrivateKey();
    const aliceAddr = privateKeyToAccount(alicePriv).address;
    const bobAddr = privateKeyToAccount(bobPriv).address;

    const initAlice = await fetch(`${baseUrl}/mcp?k=alice-token-1`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 60,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "alice", version: "1" } },
      }),
    });
    const aliceSid = initAlice.headers.get("mcp-session-id")!;

    const initBob = await fetch(`${baseUrl}/mcp?k=bob-token-2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 61,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "bob", version: "1" } },
      }),
    });
    const bobSid = initBob.headers.get("mcp-session-id")!;

    await fetch(`${baseUrl}/mcp?k=alice-token-1`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": aliceSid },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 62,
        method: "tools/call",
        params: { name: "agent_connect_wallet", arguments: { privateKey: alicePriv, dailyCapUsd: 200, perTxCapUsd: 100 } },
      }),
    });

    await fetch(`${baseUrl}/mcp?k=bob-token-2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": bobSid },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 63,
        method: "tools/call",
        params: { name: "agent_connect_wallet", arguments: { privateKey: bobPriv, dailyCapUsd: 300, perTxCapUsd: 150 } },
      }),
    });

    // Alice still gets Alice's wallet (Bob connecting did NOT overwrite Alice)
    const aliceStatusRes = await fetch(`${baseUrl}/mcp?k=alice-token-1`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": aliceSid },
      body: JSON.stringify({ jsonrpc: "2.0", id: 64, method: "tools/call", params: { name: "agent_get_status", arguments: {} } }),
    });
    const aliceStatus = JSON.parse(
      (parseMcpResponseBody(await aliceStatusRes.text()) as { result?: { content?: Array<{ text: string }> } })
        .result?.content?.[0]?.text ?? "{}"
    ) as { agentWalletAddress: string };
    expect(aliceStatus.agentWalletAddress.toLowerCase()).toBe(aliceAddr.toLowerCase());

    // Bob gets Bob's wallet and CANNOT query Alice's wallet even by passing Alice's address
    const bobStatusRes = await fetch(`${baseUrl}/mcp?k=bob-token-2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": bobSid },
      body: JSON.stringify({ jsonrpc: "2.0", id: 65, method: "tools/call", params: { name: "agent_get_status", arguments: {} } }),
    });
    const bobStatus = JSON.parse(
      (parseMcpResponseBody(await bobStatusRes.text()) as { result?: { content?: Array<{ text: string }> } })
        .result?.content?.[0]?.text ?? "{}"
    ) as { agentWalletAddress: string };
    expect(bobStatus.agentWalletAddress.toLowerCase()).toBe(bobAddr.toLowerCase());

    const bobCrossRes = await fetch(`${baseUrl}/mcp?k=bob-token-2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-session-id": bobSid },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 66,
        method: "tools/call",
        params: { name: "agent_get_status", arguments: { walletAddress: aliceAddr } },
      }),
    });
    const bobCrossBody = parseMcpResponseBody(await bobCrossRes.text()) as { result?: { isError?: boolean } };
    expect(bobCrossBody.result?.isError).toBe(true);
  });
});
