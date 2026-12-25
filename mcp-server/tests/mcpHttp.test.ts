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

    // Request revocation link and sign it with main wallet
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
      result?: { content?: Array<{ text: string }> };
    };
    const revokePayload = JSON.parse(revokeReqBody.result?.content?.[0]?.text ?? "{}") as {
      approvalUrl: string;
    };
    const token = revokePayload.approvalUrl.split("/").pop()!;
    const sig = await mainOwner.signMessage({
      message: `Smudge Guardrail Approval Token: ${token}`,
    });

    const approveRes = await fetch(`${baseUrl}/session/approve/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: mainOwner.address, signature: sig }),
    });
    expect(approveRes.status).toBe(200);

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
});
