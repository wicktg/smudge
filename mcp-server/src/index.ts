import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import express, { type Request, type Response } from "express";
import { isHex, verifyMessage, type Address, type Hex } from "viem";
import { getEnv, isSupabaseConfigured } from "./config/env.js";
import { INK_CHAIN_ID } from "./config/ink.js";
import { extractMcpScopeFromNodeReq, getGuardrailStore, runWithMcpScope } from "./db/guardrails.js";
import { sanitizeErrorMessage } from "./security/errors.js";
import { createSmudgeMcpServer } from "./tools/registerTools.js";

export function buildApp() {
  const app = createMcpExpressApp();
  app.use(express.json({ limit: "1mb" }));

  const transports = new Map<string, StreamableHTTPServerTransport>();

  app.get("/health", (_req: Request, res: Response) => {
    const env = getEnv();
    res.json({
      ok: true,
      service: "smudge-mcp",
      chainId: INK_CHAIN_ID,
      dryRun: env.DRY_RUN,
      store: isSupabaseConfigured(env) ? "supabase" : "memory",
    });
  });

  // Apply one-time limit update, pause, resume, or revoke signed by main wallet
  app.post("/session/approve/:token", async (req: Request, res: Response) => {
    const token = String(req.params.token ?? "");
    const { address, signature } = (req.body ?? {}) as { address?: string; signature?: string };

    if (!address || !signature || !isHex(signature)) {
      res.status(400).json({ ok: false, error: "address and hex signature are required." });
      return;
    }

    try {
      const valid = await verifyMessage({
        address: address as Address,
        message: `Smudge Guardrail Approval Token: ${token}`,
        signature: signature as Hex,
      });

      if (!valid) {
        res.status(401).json({ ok: false, error: "Invalid EIP-191 signature." });
        return;
      }

      const result = await getGuardrailStore().consumeApprovalRequest(token, address);
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.reason ?? "Approval failed." });
        return;
      }

      res.json({
        ok: true,
        session: {
          id: result.session?.id,
          status: result.session?.status,
          dailyCapUsd: result.session?.daily_cap_usd,
          perTxCapUsd: result.session?.per_tx_cap_usd,
          maxSlippageBps: result.session?.max_slippage_bps,
          expiresAt: result.session?.expires_at,
        },
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: sanitizeErrorMessage(err) });
    }
  });

  // Streamable HTTP MCP Endpoint (POST / GET / DELETE)
  app.all("/mcp", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    try {
      let transport: StreamableHTTPServerTransport | undefined;

      if (sessionId && transports.has(sessionId)) {
        transport = transports.get(sessionId);
      } else if (!sessionId && req.method === "POST" && isInitializeRequest(req.body)) {
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => {
            if (transport) transports.set(id, transport);
          },
          onsessionclosed: (id) => {
            transports.delete(id);
          },
        });

        const mcpServer = createSmudgeMcpServer();
        await mcpServer.connect(transport);
      } else {
        res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: "Invalid Request: Missing mcp-session-id or invalid initialization payload.",
          },
          id: null,
        });
        return;
      }

      if (!transport) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Transport unavailable" }, id: null });
        return;
      }

      const scopeId = extractMcpScopeFromNodeReq({
        headers: req.headers,
        query: req.query as Record<string, unknown>,
      });
      await runWithMcpScope(scopeId, () => transport!.handleRequest(req, res, req.body));
    } catch (err) {
      console.error("MCP request error:", sanitizeErrorMessage(err));
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error" },
          id: null,
        });
      }
    }
  });

  return app;
}

const entryArg = process.argv[1];
const isDirectRun =
  entryArg !== undefined &&
  pathToFileURL(path.resolve(entryArg)).href.toLowerCase() === import.meta.url.toLowerCase();

if (isDirectRun) {
  const env = getEnv();
  const app = buildApp();
  app.listen(env.PORT, "127.0.0.1", () => {
    console.log(
      `Smudge MCP server listening on http://127.0.0.1:${env.PORT}/mcp (chainId=${INK_CHAIN_ID}, dryRun=${env.DRY_RUN})`
    );
  });
}
