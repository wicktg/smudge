"use client";

import Link from "next/link";
import { useState } from "react";
import { CLAUDE_ICON_PATH, OPENAI_ICON_PATH, SMUDGE_SPLAT_PATH } from "./splat-path";

interface ConnectModalProps {
  open: boolean;
  onClose: () => void;
}

const MCP_ENDPOINT = "https://smudgemcp.xyz/mcp";

const CLAUDE_CONFIG = `{
  "mcpServers": {
    "smudge": {
      "url": "${MCP_ENDPOINT}"
    }
  }
}`;

export function ConnectModal({ open, onClose }: ConnectModalProps) {
  const [tab, setTab] = useState<"claude" | "openai">("claude");
  const [copied, setCopied] = useState<"url" | "json" | null>(null);

  if (!open) return null;

  const handleCopy = async (text: string, kind: "url" | "json") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90svh] w-full max-w-[440px] overflow-y-auto rounded-2xl border border-white/[0.15] bg-black p-6 text-white sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <svg
              viewBox="0 0 256 230"
              className="h-auto w-[18px] shrink-0 text-white"
              aria-hidden="true"
            >
              <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
            </svg>
            <h2
              id="connect-modal-title"
              className="font-sans text-[17px] font-medium tracking-[-0.02em] text-white"
            >
              Connect Smudge
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[#7E86A3] transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
              <path
                fill="currentColor"
                d="M3.22 3.22a.75.75 0 0 1 1.06 0L8 6.94l3.72-3.72a.75.75 0 1 1 1.06 1.06L9.06 8l3.72 3.72a.75.75 0 1 1-1.06 1.06L8 9.06l-3.72 3.72a.75.75 0 0 1-1.06-1.06L6.94 8 3.22 4.28a.75.75 0 0 1 0-1.06z"
              />
            </svg>
          </button>
        </div>

        {/* Underlined minimal client tabs */}
        <div className="mt-5 flex border-b border-white/[0.08]">
          <button
            type="button"
            onClick={() => setTab("claude")}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 border-b-[1.5px] pb-2.5 font-mono text-[13px] transition-colors ${
              tab === "claude"
                ? "border-white text-white"
                : "border-transparent text-[#6E7692] hover:text-white/80"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
              <path fill="currentColor" fillRule="evenodd" d={CLAUDE_ICON_PATH} />
            </svg>
            Claude
          </button>

          <button
            type="button"
            onClick={() => setTab("openai")}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 border-b-[1.5px] pb-2.5 font-mono text-[13px] transition-colors ${
              tab === "openai"
                ? "border-white text-white"
                : "border-transparent text-[#6E7692] hover:text-white/80"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
              <path fill="currentColor" d={OPENAI_ICON_PATH} />
            </svg>
            ChatGPT
          </button>
        </div>

        {/* Endpoint */}
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6E7692]">
              MCP Endpoint
            </span>
            <button
              type="button"
              onClick={() => handleCopy(MCP_ENDPOINT, "url")}
              className="cursor-pointer font-mono text-[11.5px] text-white/80 transition-colors hover:text-white"
            >
              {copied === "url" ? "Copied" : "Copy"}
            </button>
          </div>

          <div className="rounded-xl border border-white/[0.1] px-3.5 py-2.5 font-mono text-[13px] text-white">
            {MCP_ENDPOINT}
          </div>
        </div>

        {/* Client specific setup */}
        <div className="mt-4">
          {tab === "claude" ? (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#6E7692]">
                  claude_desktop_config.json
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(CLAUDE_CONFIG, "json")}
                  className="cursor-pointer font-mono text-[11.5px] text-white/80 transition-colors hover:text-white"
                >
                  {copied === "json" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-white/[0.1] p-3.5 font-mono text-[12px] leading-[1.6] text-[#B8C0DC]">
                {CLAUDE_CONFIG}
              </pre>
            </div>
          ) : (
            <ol className="space-y-2 py-1 font-sans text-[13.5px] leading-[1.55] text-[#AEB6D2]">
              <li>1. Open ChatGPT Settings &rarr; Connectors &rarr; Developer Mode.</li>
              <li>2. Create a connector named Smudge.</li>
              <li>3. Paste the endpoint URL above and save.</li>
            </ol>
          )}
        </div>

        {/* Minimal footer link to wallet setup */}
        <div className="mt-6 flex items-center justify-between border-t border-white/[0.08] pt-4">
          <span className="font-mono text-[11.5px] text-[#6E7692]">
            Ink Chain (57073)
          </span>
          <Link
            href="/session"
            onClick={onClose}
            className="cursor-pointer font-mono text-[12px] text-white transition-opacity hover:opacity-75"
          >
            Setup Agent Key &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
