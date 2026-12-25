"use client";

import Link from "next/link";
import { useState } from "react";
import { CLAUDE_ICON_PATH, OPENAI_ICON_PATH, SMUDGE_SPLAT_PATH } from "./splat-path";

interface ConnectModalProps {
  open: boolean;
  onClose: () => void;
}

const MCP_ENDPOINT = "https://smudge-chi.vercel.app/mcp";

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
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90svh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#3E435A]/70 bg-[#0D0F18] p-5 text-white shadow-[0_24px_80px_rgba(12,18,48,0.85)] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <svg viewBox="0 0 256 230" className="h-5 w-auto shrink-0 text-[#7D9EFA] sm:h-6" aria-hidden="true">
              <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
            </svg>
            <div>
              <h2 id="connect-modal-title" className="font-sans text-base font-semibold tracking-tight sm:text-lg">
                Connect Smudge MCP
              </h2>
              <p className="font-mono text-[11px] text-[#949CB8] sm:text-xs">Model Context Protocol on Ink</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 cursor-pointer rounded-lg border border-white/10 px-2.5 py-1 font-mono text-xs text-[#949CB8] transition hover:border-white/25 hover:text-white"
          >
            ESC
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/40 p-1">
          <button
            type="button"
            onClick={() => setTab("claude")}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 font-mono text-sm transition ${
              tab === "claude"
                ? "bg-[#1A2038] text-white shadow-sm"
                : "text-[#8E96B0] hover:text-white"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
              <path fill="currentColor" fillRule="evenodd" d={CLAUDE_ICON_PATH} />
            </svg>
            Claude
          </button>
          <button
            type="button"
            onClick={() => setTab("openai")}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 font-mono text-sm transition ${
              tab === "openai"
                ? "bg-[#1A2038] text-white shadow-sm"
                : "text-[#8E96B0] hover:text-white"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
              <path fill="currentColor" d={OPENAI_ICON_PATH} />
            </svg>
            ChatGPT
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono text-xs text-[#8E96B0]">MCP Server URL</span>
              <button
                type="button"
                onClick={() => handleCopy(MCP_ENDPOINT, "url")}
                className="cursor-pointer font-mono text-xs text-[#7D9EFA] transition hover:text-[#B4C6FF]"
              >
                {copied === "url" ? "Copied" : "Copy URL"}
              </button>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/50 px-3.5 py-2.5 font-mono text-sm text-[#E2E7FF]">
              {MCP_ENDPOINT}
            </div>
          </div>

          {tab === "claude" ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-xs text-[#8E96B0]">Claude Desktop / Connectors</span>
                <button
                  type="button"
                  onClick={() => handleCopy(CLAUDE_CONFIG, "json")}
                  className="cursor-pointer font-mono text-xs text-[#7D9EFA] transition hover:text-[#B4C6FF]"
                >
                  {copied === "json" ? "Copied" : "Copy JSON"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-white/10 bg-black/50 p-3.5 font-mono text-xs leading-relaxed text-[#CBD4F5]">
                {CLAUDE_CONFIG}
              </pre>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-black/50 p-4 font-mono text-xs leading-relaxed text-[#CBD4F5]">
              <ol className="list-inside list-decimal space-y-1.5">
                <li>Open ChatGPT Settings &rarr; Connectors &rarr; Developer Mode.</li>
                <li>Click Create Connector and name it Smudge on Ink.</li>
                <li>Paste the MCP Server URL above and save.</li>
              </ol>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-white/10 pt-3">
            <span className="font-mono text-[11px] text-[#8E96B0]">
              Want Scoped Autonomy guardrails?
            </span>
            <Link
              href="/session"
              onClick={onClose}
              className="cursor-pointer font-mono text-xs text-[#7D9EFA] transition hover:text-[#B4C6FF]"
            >
              Setup Agent Key &rarr;
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
