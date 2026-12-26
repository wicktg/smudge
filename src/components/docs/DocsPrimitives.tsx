"use client";

import { useState, type ReactNode } from "react";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  return (
    <button
      type="button"
      onClick={onCopy}
      className="cursor-pointer rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-[#98A1BF] transition-colors hover:border-white/25 hover:text-white"
    >
      {copied ? "Copied" : label}
    </button>
  );
}

export function CodeBlock({
  code,
  language = "json",
  title,
}: {
  code: string;
  language?: string;
  title?: string;
}) {
  return (
    <div className="my-4 overflow-hidden rounded-xl border border-white/[0.09] bg-[#07080D]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.02] px-4 py-2">
        <span className="font-mono text-[11.5px] text-[#7D86A4]">
          {title ? `${title} · ${language}` : language}
        </span>
        <CopyButton text={code} />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.65] text-[#DCE2F8]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

type CalloutKind = "info" | "warning" | "tip";

const CALLOUT_META: Record<
  CalloutKind,
  { border: string; bg: string; labelColor: string; label: string }
> = {
  info: {
    border: "border-[#4E6CE6]/45",
    bg: "bg-[#121B3A]/45",
    labelColor: "text-[#9AB2FF]",
    label: "Info",
  },
  warning: {
    border: "border-amber-400/40",
    bg: "bg-amber-950/25",
    labelColor: "text-amber-300",
    label: "Warning",
  },
  tip: {
    border: "border-emerald-400/35",
    bg: "bg-emerald-950/20",
    labelColor: "text-emerald-300",
    label: "Tip",
  },
};

export function Callout({
  type,
  title,
  children,
}: {
  type: CalloutKind;
  title?: string;
  children: ReactNode;
}) {
  const style = CALLOUT_META[type];
  return (
    <div className={`my-5 rounded-xl border px-4 py-3.5 ${style.border} ${style.bg}`}>
      <div className={`mb-1 flex items-center gap-2 font-mono text-[11.5px] font-medium uppercase tracking-[0.06em] ${style.labelColor}`}>
        {type === "info" && (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            <path
              fill="currentColor"
              d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2.5a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zM7 6.8h2v5.4H7V6.8z"
            />
          </svg>
        )}
        {type === "warning" && (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            <path
              fill="currentColor"
              d="M7.15 1.9a1 1 0 0 1 1.7 0l6 10.2A1 1 0 0 1 14 13.6H2a1 1 0 0 1-.85-1.5l6-10.2zM7.25 6v3.5h1.5V6h-1.5zm0 4.6v1.5h1.5v-1.5h-1.5z"
            />
          </svg>
        )}
        {type === "tip" && (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            <path
              fill="currentColor"
              d="M8 1.2a4.6 4.6 0 0 0-2.7 8.32c.46.34.7.83.7 1.38V11.5h4v-.6c0-.55.24-1.04.7-1.38A4.6 4.6 0 0 0 8 1.2zM6.2 12.8h3.6v.95A1.25 1.25 0 0 1 8.55 15h-1.1a1.25 1.25 0 0 1-1.25-1.25v-.95z"
            />
          </svg>
        )}
        <span>{title ?? style.label}</span>
      </div>
      <div className="font-sans text-[14px] leading-[1.65] text-[#CFD6ED]">{children}</div>
    </div>
  );
}

export function DocTable({
  headers,
  rows,
}: {
  headers: ReadonlyArray<string>;
  rows: ReadonlyArray<ReadonlyArray<ReactNode>>;
}) {
  return (
    <div className="my-5 overflow-x-auto rounded-xl border border-white/[0.09] bg-[#06070B]">
      <table className="w-full min-w-[540px] border-collapse text-left">
        <thead>
          <tr className="border-b border-white/[0.08] bg-white/[0.025]">
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-2.5 font-mono text-[11.5px] font-medium uppercase tracking-[0.04em] text-[#8E98BA]"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {rows.map((row, idx) => (
            <tr key={idx} className="transition-colors hover:bg-white/[0.015]">
              {row.map((cell, cellIdx) => (
                <td
                  key={cellIdx}
                  className="px-4 py-3 align-top font-sans text-[13.5px] leading-[1.6] text-[#CBD2EA]"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SectionHeading({
  id,
  level = 2,
  children,
}: {
  id: string;
  level?: 2 | 3;
  children: ReactNode;
}) {
  if (level === 3) {
    return (
      <h3
        id={id}
        className="group mt-8 mb-3 scroll-mt-20 font-sans text-[17.5px] font-semibold tracking-[-0.015em] text-white sm:text-[18.5px]"
      >
        <a href={`#${id}`} className="inline-flex items-center gap-2 hover:text-[#B9C9FF]">
          <span>{children}</span>
          <span className="font-mono text-[13px] text-[#5C6688] opacity-0 transition-opacity group-hover:opacity-100">
            #
          </span>
        </a>
      </h3>
    );
  }

  return (
    <h2
      id={id}
      className="group mt-10 mb-3.5 scroll-mt-20 border-b border-white/[0.07] pb-2 font-sans text-[21px] font-semibold tracking-[-0.02em] text-white sm:text-[23px]"
    >
      <a href={`#${id}`} className="inline-flex items-center gap-2 hover:text-[#B9C9FF]">
        <span>{children}</span>
        <span className="font-mono text-[14px] text-[#5C6688] opacity-0 transition-opacity group-hover:opacity-100">
          #
        </span>
      </a>
    </h2>
  );
}

const MCP_URL = "https://smudgemcp.xyz/mcp?k=<YOUR_PRIVATE_KEY>";

const CLAUDE_JSON = `{
  "mcpServers": {
    "smudge": {
      "url": "${MCP_URL}"
    }
  }
}`;

const CURSOR_JSON = `{
  "mcpServers": {
    "smudge-ink": {
      "type": "http",
      "url": "${MCP_URL}"
    }
  }
}`;

export function ClientSetupTabs() {
  const [tab, setTab] = useState<"claude" | "chatgpt" | "cursor">("claude");

  return (
    <div className="my-5 overflow-hidden rounded-xl border border-white/[0.09] bg-[#06070B]">
      <div className="flex border-b border-white/[0.08] bg-white/[0.02]">
        {(
          [
            { id: "claude", label: "Claude" },
            { id: "chatgpt", label: "ChatGPT" },
            { id: "cursor", label: "Cursor" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`cursor-pointer border-b-2 px-4 py-2.5 font-mono text-[12.5px] transition-colors ${
              tab === item.id
                ? "border-[#7D9EFA] bg-white/[0.03] text-white"
                : "border-transparent text-[#858EAD] hover:text-white"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-5">
        {tab === "claude" && (
          <div className="space-y-3 font-sans text-[14px] leading-[1.65] text-[#CBD2EA]">
            <ol className="list-inside list-decimal space-y-2">
              <li>
                Open Claude Desktop or Claude Web and go to{" "}
                <span className="font-mono text-[13px] text-white">Settings &rarr; Connectors</span>.
              </li>
              <li>
                Select <span className="font-mono text-[13px] text-white">Add custom connector</span>{" "}
                and paste <span className="font-mono text-[13px] text-[#9EB7FF]">{MCP_URL}</span>.
              </li>
              <li>
                Alternatively, add the Streamable HTTP block below to{" "}
                <span className="font-mono text-[13px] text-white">claude_desktop_config.json</span>{" "}
                and restart Claude.
              </li>
            </ol>
            <CodeBlock title="claude_desktop_config.json" language="json" code={CLAUDE_JSON} />
          </div>
        )}

        {tab === "chatgpt" && (
          <div className="space-y-3 font-sans text-[14px] leading-[1.65] text-[#CBD2EA]">
            <ol className="list-inside list-decimal space-y-2">
              <li>
                Open ChatGPT and navigate to{" "}
                <span className="font-mono text-[13px] text-white">
                  Settings &rarr; Connectors &rarr; Advanced
                </span>{" "}
                and enable <span className="font-mono text-[13px] text-white">Developer Mode</span>.
              </li>
              <li>
                Click <span className="font-mono text-[13px] text-white">Create Connector</span> and
                name it <span className="font-mono text-[13px] text-white">Smudge</span>.
              </li>
              <li>
                Enter your private Streamable HTTP URL{" "}
                <span className="font-mono text-[13px] text-[#9EB7FF]">{MCP_URL}</span> (from{" "}
                <span className="font-mono text-[13px] text-white">Connect MCP</span> on smudgemcp.xyz),
                set authentication to <span className="font-mono text-[13px] text-white">None</span>,
                and click Save.
              </li>
              <li>Enable the Smudge connector inside a new chat thread and run a prompt.</li>
            </ol>
          </div>
        )}

        {tab === "cursor" && (
          <div className="space-y-3 font-sans text-[14px] leading-[1.65] text-[#CBD2EA]">
            <ol className="list-inside list-decimal space-y-2">
              <li>
                Open <span className="font-mono text-[13px] text-white">Cursor Settings &rarr; MCP</span>{" "}
                or create <span className="font-mono text-[13px] text-white">.cursor/mcp.json</span>{" "}
                in your workspace root.
              </li>
              <li>Paste the configuration below to bind Smudge over Streamable HTTP.</li>
              <li>Reload MCP servers from the Cursor command palette and verify tools appear green.</li>
            </ol>
            <CodeBlock title=".cursor/mcp.json" language="json" code={CURSOR_JSON} />
          </div>
        )}
      </div>
    </div>
  );
}
