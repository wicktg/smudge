import { isAddress, isHex, verifyMessage, type Address, type Hex } from "viem";
import { sanitizeErrorMessage } from "@/lib/mcp/crypto";
import { consumeApprovalRequest, getApprovalPreview, getSupabaseClient } from "@/lib/mcp/supabase";

export async function GET(req: Request) {
  if (!getSupabaseClient()) {
    return Response.json(
      { ok: false, error: "Supabase credentials are not configured." },
      { status: 500 }
    );
  }
  const url = new URL(req.url);
  const token = url.searchParams.get("token")?.trim();
  if (!token) {
    return Response.json({ ok: false, error: "Missing approval token." }, { status: 400 });
  }

  const approval = await getApprovalPreview(token);
  if (!approval) {
    return Response.json({ ok: false, error: "Approval link not found." }, { status: 404 });
  }

  return Response.json({
    ok: true,
    approval: {
      action: approval.action,
      mainWalletAddress: approval.main_wallet_address,
      proposedLimits: approval.proposed_limits,
      expiresAt: approval.expires_at,
      usedAt: approval.used_at,
    },
  });
}

export async function POST(req: Request) {
  if (!getSupabaseClient()) {
    return Response.json(
      { ok: false, error: "Supabase credentials are not configured." },
      { status: 500 }
    );
  }

  try {
    const body = (await req.json()) as {
      token?: string;
      address?: string;
      signature?: string;
    };

    if (!body.token || !body.address || !body.signature) {
      return Response.json(
        { ok: false, error: "token, address, and signature are required." },
        { status: 400 }
      );
    }

    if (!isAddress(body.address) || !isHex(body.signature)) {
      return Response.json(
        { ok: false, error: "Invalid EVM address or hex signature." },
        { status: 400 }
      );
    }

    const valid = await verifyMessage({
      address: body.address as Address,
      message: `Smudge Guardrail Approval Token: ${body.token}`,
      signature: body.signature as Hex,
    });

    if (!valid) {
      return Response.json(
        { ok: false, error: "Invalid EIP-191 wallet signature." },
        { status: 401 }
      );
    }

    const result = await consumeApprovalRequest(body.token, body.address);
    if (!result.ok) {
      return Response.json(
        { ok: false, error: result.reason ?? "Approval failed." },
        { status: 400 }
      );
    }

    return Response.json({
      ok: true,
      session: {
        id: result.session?.id,
        status: result.session?.status,
        mainWalletAddress: result.session?.main_wallet_address,
        agentWalletAddress: result.session?.agent_wallet_address,
        dailyCapUsd: result.session?.daily_cap_usd,
        perTxCapUsd: result.session?.per_tx_cap_usd,
        maxSlippageBps: result.session?.max_slippage_bps,
        expiresAt: result.session?.expires_at,
      },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
