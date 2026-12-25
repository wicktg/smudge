"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SMUDGE_SPLAT_PATH } from "@/components/splat-path";

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface ApprovalPreview {
  action: string;
  mainWalletAddress: string;
  proposedLimits: Record<string, unknown>;
  expiresAt: string;
  usedAt: string | null;
}

export function ApprovalClient({ token }: { token: string }) {
  const [preview, setPreview] = useState<ApprovalPreview | null>(null);
  const [account, setAccount] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ status: string; dailyCapUsd: number } | null>(null);

  useEffect(() => {
    fetch(`/api/session/approve?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = (await r.json()) as {
          ok: boolean;
          error?: string;
          approval?: ApprovalPreview;
        };
        if (!r.ok || !j.ok || !j.approval) {
          throw new Error(j.error ?? "Approval link invalid or expired.");
        }
        setPreview(j.approval);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load approval."))
      .finally(() => setLoading(false));
  }, [token]);

  const getEthereum = (): EthereumProvider | undefined => {
    return (window as unknown as { ethereum?: EthereumProvider }).ethereum;
  };

  const connectWallet = async () => {
    setError(null);
    const eth = getEthereum();
    if (!eth) {
      setError("No browser wallet detected. Install MetaMask or Rabby.");
      return;
    }
    try {
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      if (accounts[0]) setAccount(accounts[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet connection failed.");
    }
  };

  const confirmSignature = async () => {
    setError(null);
    const eth = getEthereum();
    if (!eth || !account) {
      setError("Connect your primary wallet first.");
      return;
    }

    setSubmitting(true);
    try {
      const message = `Smudge Guardrail Approval Token: ${token}`;
      const signature = (await eth.request({
        method: "personal_sign",
        params: [message, account],
      })) as string;

      const res = await fetch("/api/session/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, address: account, signature }),
      });

      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        session?: { status: string; dailyCapUsd: number };
      };
      if (!res.ok || !json.ok || !json.session) {
        throw new Error(json.error ?? "Failed to verify approval signature.");
      }
      setDone(json.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signature cancelled.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-black px-5 py-10 text-white sm:px-6 sm:py-16">
      <div className="mx-auto w-full max-w-[520px]">
        <div className="mb-10 flex items-center justify-between">
          <Link href="/" className="flex cursor-pointer items-center gap-2.5 text-white">
            <svg viewBox="0 0 256 230" className="h-auto w-[22px]" aria-hidden="true">
              <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
            </svg>
            <span className="font-sans text-[17px] font-semibold tracking-[-0.02em]">
              Smudge
            </span>
          </Link>
        </div>

        <h1 className="font-sans text-[26px] font-semibold tracking-[-0.025em] text-white sm:text-[30px]">
          Approve Guardrail Change
        </h1>
        <p className="mt-2 font-sans text-[14.5px] leading-[1.6] text-[#8E96B2]">
          Review the pending MCP session update below and sign once with your primary wallet.
        </p>

        {loading ? (
          <div className="mt-8 rounded-2xl border border-white/[0.08] bg-[#07080D] p-6 font-mono text-[13px] text-[#8E96B2]">
            Loading challenge...
          </div>
        ) : done ? (
          <div className="mt-8 space-y-3 rounded-2xl border border-emerald-400/35 bg-emerald-950/20 p-6">
            <div className="font-mono text-[12px] uppercase tracking-[0.06em] text-emerald-300">
              Guardrails Updated
            </div>
            <p className="font-sans text-[14.5px] text-white">
              Session status is now <span className="font-mono">{done.status}</span> (Daily Cap: $
              {done.dailyCapUsd}). You can return to Claude or ChatGPT now.
            </p>
          </div>
        ) : preview ? (
          <div className="mt-8 space-y-5 rounded-2xl border border-white/[0.1] bg-[#07080D] p-6">
            <div className="space-y-2 font-mono text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-[#7D86A4]">Action</span>
                <span className="uppercase text-white">{preview.action}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[#7D86A4]">Required Signer</span>
                <span className="truncate text-[#B3C7FF]">{preview.mainWalletAddress}</span>
              </div>
            </div>

            {Object.keys(preview.proposedLimits ?? {}).length > 0 && (
              <pre className="overflow-x-auto rounded-xl border border-white/[0.08] bg-black p-3.5 font-mono text-[12px] text-[#CBD2EA]">
                {JSON.stringify(preview.proposedLimits, null, 2)}
              </pre>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
              <span className="font-mono text-[12.5px] text-[#9DA5C4]">
                {account ? `${account.slice(0, 6)}...${account.slice(-4)}` : "Wallet disconnected"}
              </span>
              <button
                type="button"
                onClick={connectWallet}
                className="cursor-pointer rounded-full border border-[#383B4A] bg-black px-4 py-2 font-mono text-[12px] text-white transition hover:border-[#626A85]"
              >
                {account ? "Switch Wallet" : "Connect Wallet"}
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-red-400/35 bg-red-950/25 px-3.5 py-2.5 font-mono text-[12px] text-red-200">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={submitting || !account || Boolean(preview.usedAt)}
              onClick={confirmSignature}
              className="w-full cursor-pointer rounded-full border border-[#47538A] bg-[#1B2C7A] py-3 font-mono text-[13.5px] font-medium text-white transition hover:bg-[#23399B] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {preview.usedAt
                ? "Already Used"
                : submitting
                  ? "Signing..."
                  : "Sign & Confirm Update"}
            </button>
          </div>
        ) : (
          <div className="mt-8 rounded-2xl border border-red-400/35 bg-red-950/25 p-5 font-mono text-[13px] text-red-200">
            {error ?? "Approval request unavailable."}
          </div>
        )}
      </div>
    </div>
  );
}
