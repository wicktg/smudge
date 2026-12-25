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
      "execute_swap",
      "ink_get_balances",
      "ink_get_positions",
      "nado_get_markets",
      "nado_place_order",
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
});
