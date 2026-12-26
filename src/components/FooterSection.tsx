"use client";

import Link from "next/link";
import { useState } from "react";
import { SMUDGE_TOKEN_CA } from "@/lib/siteConfig";
import { SMUDGE_SPLAT_PATH } from "./splat-path";

export function FooterSection() {
  const [copied, setCopied] = useState(false);

  const handleCopyCa = async () => {
    try {
      await navigator.clipboard.writeText(SMUDGE_TOKEN_CA);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <footer
      aria-label="Site footer"
      className="relative w-full overflow-hidden bg-black px-5 pb-12 pt-20 sm:px-6 sm:pb-20 sm:pt-32"
      style={{
        background: [
          "radial-gradient(115% 65% at 50% 62%, rgba(242, 240, 253, 0.98) 0%, rgba(224, 216, 254, 0.90) 32%, rgba(164, 178, 246, 0.72) 56%, rgba(75, 133, 202, 0.44) 78%, transparent 100%)",
          "linear-gradient(180deg, #000000 0%, #09172E 14%, #3567A8 26%, #8CA7F2 38%, #DFD5FE 52%, #F2F0FD 66%, #DCD3FE 82%, #A6B8FB 100%)",
        ].join(", "),
      }}
    >
      <div className="relative z-10 mx-auto flex max-w-[1140px] flex-col items-center text-center">
        {/* Centered Smudge logo and name */}
        <div className="flex items-center gap-2.5">
          <svg
            viewBox="0 0 256 230"
            className="h-auto w-[24px] shrink-0 text-black sm:w-[28px]"
            aria-hidden="true"
          >
            <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
          </svg>
          <span className="font-sans text-[21px] font-semibold leading-none tracking-[-0.025em] text-black sm:text-[24px]">
            Smudge
          </span>
        </div>

        {/* Below that: X and Docs */}
        <div className="mt-5 flex items-center justify-center gap-2 sm:mt-6 sm:gap-3">
          <a
            href="https://x.com/smudgemcp"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Smudge on X"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-black/80 transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
          >
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
              <path
                fill="currentColor"
                d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
              />
            </svg>
          </a>

          <Link
            href="/docs"
            aria-label="Smudge GitBook Documentation"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-black/80 transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
          >
            <svg viewBox="0 0 24 21.82" className="h-[19px] w-[19px]" aria-hidden="true">
              <path
                fill="currentColor"
                d="M11.91 0.07C12.69 -0.05,13.57 0.32,14.34 0.62C15.12 0.93,15.82 1.46,16.56 1.88C17.30 2.30,18.04 2.72,18.78 3.13C19.52 3.55,20.31 3.92,21.00 4.39C21.69 4.86,22.83 5.38,22.93 5.94C23.03 6.51,22.20 7.26,21.61 7.77C21.02 8.28,20.13 8.61,19.39 9.03C18.65 9.44,17.91 9.86,17.17 10.28C16.43 10.70,15.70 11.17,14.95 11.54C14.19 11.90,13.41 12.47,12.64 12.47C11.87 12.47,11.08 11.90,10.32 11.54C9.57 11.18,8.84 10.70,8.10 10.29C7.36 9.87,6.66 9.32,5.88 9.03C5.11 8.74,4.08 8.28,3.47 8.53C2.85 8.78,2.37 9.77,2.18 10.54C2.00 11.30,2.06 12.36,2.35 13.11C2.64 13.85,3.31 14.46,3.93 15.02C4.54 15.58,5.32 16.01,6.04 16.46C6.76 16.91,7.52 17.30,8.25 17.72C8.99 18.14,9.70 18.66,10.47 18.98C11.25 19.30,12.12 19.70,12.91 19.64C13.70 19.57,14.45 18.99,15.20 18.61C15.95 18.23,16.68 17.76,17.41 17.34C18.15 16.91,18.89 16.49,19.62 16.06C20.35 15.63,21.50 15.32,21.79 14.75C22.08 14.19,21.82 12.82,21.38 12.69C20.95 12.56,19.91 13.56,19.18 13.98C18.44 14.41,17.70 14.82,16.96 15.24C16.22 15.66,15.49 16.13,14.74 16.50C13.98 16.87,13.19 17.49,12.43 17.45C11.67 17.42,10.93 16.69,10.19 16.28C9.45 15.88,8.72 15.44,7.98 15.02C7.24 14.59,6.41 14.25,5.76 13.75C5.11 13.26,4.07 12.43,4.06 12.05C4.04 11.67,5.05 11.34,5.69 11.45C6.34 11.56,7.17 12.30,7.91 12.72C8.65 13.14,9.36 13.61,10.13 13.98C10.89 14.36,11.69 14.95,12.47 14.96C13.25 14.97,14.05 14.40,14.80 14.03C15.56 13.66,16.28 13.18,17.01 12.76C17.75 12.33,18.49 11.91,19.23 11.48C19.96 11.06,20.70 10.49,21.43 10.21C22.17 9.92,23.22 9.43,23.65 9.77C24.08 10.11,23.94 11.41,24.00 12.26C24.06 13.11,24.25 14.12,24.00 14.88C23.75 15.64,23.11 16.29,22.48 16.82C21.86 17.36,21.00 17.66,20.26 18.08C19.52 18.50,18.78 18.91,18.04 19.33C17.30 19.75,16.58 20.21,15.82 20.59C15.06 20.96,14.28 21.45,13.48 21.60C12.68 21.75,11.81 21.72,11.03 21.50C10.25 21.28,9.54 20.69,8.80 20.27C8.06 19.86,7.32 19.44,6.58 19.02C5.84 18.60,5.09 18.20,4.36 17.77C3.63 17.33,2.81 16.97,2.21 16.39C1.61 15.82,1.11 15.05,0.75 14.30C0.38 13.55,0.07 12.72,0.00 11.90C-0.07 11.07,0.10 10.18,0.30 9.37C0.51 8.56,0.77 7.73,1.23 7.03C1.70 6.33,2.41 5.70,3.08 5.18C3.76 4.66,4.55 4.33,5.29 3.90C6.02 3.48,6.76 3.05,7.50 2.63C8.23 2.20,8.97 1.78,9.70 1.35C10.44 0.93,11.14 0.19,11.91 0.07Z"
              />
            </svg>
          </Link>
        </div>

        {/* Below X and Docs: Token CA pill */}
        <button
          type="button"
          onClick={handleCopyCa}
          aria-label="Copy $SMUDGE Token Contract Address"
          className="mt-4 inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full border border-black/15 bg-black/[0.05] px-3.5 py-1.5 font-mono text-[11.5px] tracking-[-0.01em] text-black/85 transition-colors hover:border-black/30 hover:bg-black/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black sm:mt-5 sm:px-4 sm:text-[12px]"
        >
          <span className="shrink-0 text-black/60">$SMUDGE CA:</span>
          <span className="truncate font-medium text-black">{SMUDGE_TOKEN_CA}</span>
          <span className="shrink-0 text-[10.5px] uppercase tracking-[0.04em] text-black/60">
            {copied ? "Copied" : "Copy"}
          </span>
        </button>

        {/* Below that: copyright line */}
        <p className="mt-5 font-mono text-[12px] tracking-[-0.01em] text-black/75 sm:mt-6 sm:text-[12.5px]">
          &copy; 2026 Smudge. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
