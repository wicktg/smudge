import { isAddress, isHex, verifyMessage, type Address, type Hex } from "viem";
import { z } from "zod";
import { sanitizeErrorMessage } from "@/lib/mcp/crypto";
import { createScopedSession, getSupabaseClient } from "@/lib/mcp/supabase";

const CreateSessionSchema = z.object({
  address: z.string(),
  signature: z.string(),
  message: z.string(),
  dailyCapUsd: z.number().min(10).max(100000),
  perTxCapUsd: z.number().min(5).max(50000),
  maxSlippageBps: z.number().int().min(1).max(500),
  allowedProtocols: z.array(z.enum(["nado", "xstocks", "dex"])).min(1),
  expiryDays: z.number().int().min(1).max(90),
});

export async function POST(req: Request) {
  if (!getSupabaseClient()) {
    return Response.json(
      { ok: false, error: "Supabase credentials are not configured on this server." },
      { status: 500 }
    );
  }

  try {
    const raw = await req.json();
    const parsed = CreateSessionSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { ok: false, error: "Invalid session parameters." },
        { status: 400 }
      );
    }

    const { address, signature, message } = parsed.data;
    if (!isAddress(address) || !isHex(signature)) {
      return Response.json(
        { ok: false, error: "Invalid wallet address or hex signature." },
        { status: 400 }
      );
    }

    if (!message.includes("Smudge Scoped Autonomy Provisioning") || !message.includes(address)) {
      return Response.json(
        { ok: false, error: "Invalid provisioning challenge payload." },
        { status: 400 }
      );
    }

    const valid = await verifyMessage({
      address: address as Address,
      message,
      signature: signature as Hex,
    });

    if (!valid) {
      return Response.json(
        { ok: false, error: "EIP-191 wallet signature verification failed." },
        { status: 401 }
      );
    }

    const session = await createScopedSession({
      mainWalletAddress: address,
      dailyCapUsd: parsed.data.dailyCapUsd,
      perTxCapUsd: parsed.data.perTxCapUsd,
      maxSlippageBps: parsed.data.maxSlippageBps,
      allowedProtocols: parsed.data.allowedProtocols,
      expiryDays: parsed.data.expiryDays,
    });

    return Response.json({
      ok: true,
      session: {
        id: session.id,
        status: session.status,
        mainWalletAddress: session.main_wallet_address,
        agentWalletAddress: session.agent_wallet_address,
        dailyCapUsd: session.daily_cap_usd,
        perTxCapUsd: session.per_tx_cap_usd,
        maxSlippageBps: session.max_slippage_bps,
        allowedProtocols: session.allowed_protocols,
        allowedContracts: session.allowed_contracts,
        expiresAt: session.expires_at,
      },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
