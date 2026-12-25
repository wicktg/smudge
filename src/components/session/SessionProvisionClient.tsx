"use client";

import Link from "next/link";
import { useState } from "react";
import { SMUDGE_SPLAT_PATH } from "@/components/splat-path";

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface CreatedSession {
  id: string;
  status: string;
  mainWalletAddress: string;
  agentWalletAddress: string;
  dailyCapUsd: number;
  perTxCapUsd: number;
  maxSlippageBps: number;
  allowedProtocols: string[];
  expiresAt: string;
}

export function SessionProvisionClient() {
  const [account, setAccount] = useState<string>("");
  const [dailyCapUsd, setDailyCapUsd] = useState(500);
  const [perTxCapUsd, setPerTxCapUsd] = useState(250);
  const [maxSlippageBps, setMaxSlippageBps] = useState(50);
  const [expiryDays, setExpiryDays] = useState(7);
  const [protocols, setProtocols] = useState<Array<"nado" | "xstocks" | "dex">>([
    "nado",
    "xstocks",
    "dex",
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedSession | null>(null);
  const [copied, setCopied] = useState(false);

  const getEthereum = (): EthereumProvider | undefined => {
    return (window as unknown as { ethereum?: EthereumProvider }).ethereum;
  };

  const connectWallet = async () => {
    setError(null);
    const eth = getEthereum();
    if (!eth) {
      setError("No browser wallet detected. Install MetaMask or Rabby to continue.");
      return;
    }
    try {
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      if (accounts[0]) setAccount(accounts[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet connection cancelled.");
    }
  };

  const toggleProtocol = (p: "nado" | "xstocks" | "dex") => {
    setProtocols((prev) =>
      prev.includes(p) ? (prev.length > 1 ? prev.filter((x) => x !== p) : prev) : [...prev, p]
    );
  };

  const handleProvision = async () => {
    setError(null);
    const eth = getEthereum();
    if (!eth || !account) {
      setError("Connect your main wallet first.");
      return;
    }

    setBusy(true);
    try {
      const message = [
        "Smudge Scoped Autonomy Provisioning",
        `Main Wallet: ${account}`,
        `Chain ID: 57073 (Ink)`,
        `Daily Cap: $${dailyCapUsd}`,
        `Per-Tx Cap: $${perTxCapUsd}`,
        `Max Slippage: ${maxSlippageBps} bps`,
        `Protocols: ${protocols.join(",")}`,
        `Expiry Days: ${expiryDays}`,
      ].join("\n");

      const signature = (await eth.request({
        method: "personal_sign",
        params: [message, account],
      })) as string;

      const res = await fetch("/api/session/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: account,
          signature,
          message,
          dailyCapUsd,
          perTxCapUsd,
          maxSlippageBps,
          allowedProtocols: protocols,
          expiryDays,
        }),
      });

      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        session?: CreatedSession;
      };
      if (!res.ok || !json.ok || !json.session) {
        throw new Error(json.error ?? "Failed to create scoped session.");
      }

      setCreated(json.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Provisioning failed.");
    } finally {
      setBusy(false);
    }
  };

  const copyAgentAddress = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(created.agentWalletAddress);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="min-h-screen w-full bg-black px-5 py-10 text-white sm:px-6 sm:py-16">
      <div className="mx-auto w-full max-w-[560px]">
        <div className="mb-10 flex items-center justify-between">
          <Link href="/" className="flex cursor-pointer items-center gap-2.5 text-white">
            <svg viewBox="0 0 256 230" className="h-auto w-[22px]" aria-hidden="true">
              <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
            </svg>
            <span className="font-sans text-[17px] font-semibold tracking-[-0.02em]">
              Smudge
            </span>
          </Link>
          <Link
            href="/docs"
            className="cursor-pointer font-mono text-[12px] text-[#8D96B5] transition-colors hover:text-white"
          >
            Docs
          </Link>
        </div>

        <h1 className="font-sans text-[28px] font-semibold tracking-[-0.025em] text-white sm:text-[32px]">
          Scoped Autonomy Setup
        </h1>
        <p className="mt-2 font-sans text-[14.5px] leading-[1.6] text-[#8E96B2]">
          Sign once with your primary wallet to spin up an isolated agent key on Ink Chain (57073)
          with hard spend limits. Your main private key stays in your wallet.
        </p>

        {created ? (
          <div className="mt-8 space-y-5 rounded-2xl border border-white/[0.1] bg-[#07080D] p-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11.5px] uppercase tracking-[0.06em] text-emerald-300">
                Agent Key Active
              </span>
              <span className="font-mono text-[11.5px] text-[#7D86A4]">Chain ID: 57073</span>
            </div>

            <div>
              <div className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-[#7D86A4]">
                Scoped Agent Wallet Address (Fund with ETH/USDG on Ink)
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-black px-3.5 py-2.5">
                <code className="break-all font-mono text-[13px] text-[#B3C7FF]">
                  {created.agentWalletAddress}
                </code>
                <button
                  type="button"
                  onClick={copyAgentAddress}
                  className="shrink-0 cursor-pointer rounded-md border border-white/10 px-2.5 py-1 font-mono text-[11px] text-white transition hover:border-white/25"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono text-[12.5px]">
              <div className="rounded-xl border border-white/[0.06] bg-black/60 p-3">
                <div className="text-[11px] text-[#737C9B]">Daily Cap</div>
                <div className="mt-1 text-white">${created.dailyCapUsd}</div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-black/60 p-3">
                <div className="text-[11px] text-[#737C9B]">Per-Tx Cap</div>
                <div className="mt-1 text-white">${created.perTxCapUsd}</div>
              </div>
            </div>

            <p className="font-sans text-[13.5px] leading-[1.6] text-[#9DA5C4]">
              Connect Claude or ChatGPT to{" "}
              <span className="font-mono text-white">https://smudge-chi.vercel.app/mcp</span> and
              ask: &quot;Call agent_get_status and check my Ink balances.&quot;
            </p>
          </div>
        ) : (
          <div className="mt-8 space-y-5 rounded-2xl border border-white/[0.1] bg-[#07080D] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#7D86A4]">
                  Main Wallet
                </div>
                <div className="mt-1 font-mono text-[13px] text-white">
                  {account ? `${account.slice(0, 6)}...${account.slice(-4)}` : "Not connected"}
                </div>
              </div>
              <button
                type="button"
                onClick={connectWallet}
                className="cursor-pointer rounded-full border border-[#383B4A] bg-black px-4 py-2 font-mono text-[12.5px] text-white transition-colors hover:border-[#626A85]"
              >
                {account ? "Switch Wallet" : "Connect Wallet"}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="font-mono text-[11.5px] text-[#8E96B2]">Daily Cap (USD)</span>
                <input
                  type="number"
                  min={10}
                  max={100000}
                  value={dailyCapUsd}
                  onChange={(e) => setDailyCapUsd(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-black px-3.5 py-2 font-mono text-[13.5px] text-white focus:border-[#7D9EFA] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[11.5px] text-[#8E96B2]">Per-Tx Cap (USD)</span>
                <input
                  type="number"
                  min={5}
                  max={50000}
                  value={perTxCapUsd}
                  onChange={(e) => setPerTxCapUsd(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-black px-3.5 py-2 font-mono text-[13.5px] text-white focus:border-[#7D9EFA] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[11.5px] text-[#8E96B2]">Max Slippage (bps)</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={maxSlippageBps}
                  onChange={(e) => setMaxSlippageBps(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-black px-3.5 py-2 font-mono text-[13.5px] text-white focus:border-[#7D9EFA] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[11.5px] text-[#8E96B2]">Expiry (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-black px-3.5 py-2 font-mono text-[13.5px] text-white focus:border-[#7D9EFA] focus:outline-none"
                />
              </label>
            </div>

            <div>
              <div className="mb-2 font-mono text-[11.5px] text-[#8E96B2]">
                Approved Ink Protocols
              </div>
              <div className="flex flex-wrap gap-2">
                {(["nado", "xstocks", "dex"] as const).map((p) => {
                  const active = protocols.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => toggleProtocol(p)}
                      className={`cursor-pointer rounded-lg border px-3 py-1.5 font-mono text-[12px] transition-colors ${
                        active
                          ? "border-[#5B79EB] bg-[#162356] text-white"
                          : "border-white/10 bg-black text-[#848CA8] hover:text-white"
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-400/35 bg-red-950/25 px-3.5 py-2.5 font-mono text-[12px] text-red-200">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={busy || !account}
              onClick={handleProvision}
              className="w-full cursor-pointer rounded-full border border-[#47538A] bg-[#1B2C7A] py-3 font-mono text-[13.5px] font-medium text-white transition-colors hover:bg-[#23399B] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? "Waiting for signature..." : "Sign & Create Scoped Agent Key"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
