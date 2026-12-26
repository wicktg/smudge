"use client";

import { useEffect, useState } from "react";
import { SMUDGE_LIVE_URL } from "@/lib/siteConfig";
import { ChatShowcase } from "./ChatShowcase";
import { ConnectModal } from "./ConnectModal";
import { FaqSection } from "./FaqSection";
import { FooterSection } from "./FooterSection";
import { SmudgeHero } from "./SmudgeHero";
import { SMUDGE_SPLAT_PATH } from "./splat-path";

export function SmudgeExperience() {
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  return (
    <>
      {/* Persistent centered website notification */}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-40 flex justify-center px-4 sm:top-5">
        <a
          href={SMUDGE_LIVE_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="$SMUDGE is live — open token page"
          className="pointer-events-auto group inline-flex items-center gap-2 rounded-full border border-[#323648] bg-black px-3.5 py-1.5 font-mono text-[12px] tracking-[-0.01em] text-[#F2F0FD] transition-colors duration-200 hover:border-[#6A759E] hover:bg-[#090A0F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7D9EFA] sm:gap-2.5 sm:px-4 sm:py-1.5 sm:text-[12.5px]"
        >
          <svg
            viewBox="0 0 256 230"
            aria-hidden="true"
            className="h-auto w-[13px] shrink-0 text-white"
          >
            <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
          </svg>
          <span className="font-medium text-white">$SMUDGE</span>
          <span className="text-[#B8C2E6]">is live</span>
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[#9EB2F5] transition-transform duration-200 group-hover:translate-x-0.5"
          >
            <path
              fill="currentColor"
              d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06z"
            />
          </svg>
        </a>
      </div>

      <SmudgeHero onOpenConnect={() => setModalOpen(true)} />
      <ChatShowcase />
      <FaqSection />
      <FooterSection />
      <ConnectModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
