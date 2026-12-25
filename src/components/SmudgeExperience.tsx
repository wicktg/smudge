"use client";

import { useEffect, useState } from "react";
import { ChatShowcase } from "./ChatShowcase";
import { ConnectModal } from "./ConnectModal";
import { FaqSection } from "./FaqSection";
import { FooterSection } from "./FooterSection";
import { SmudgeHero } from "./SmudgeHero";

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
      <SmudgeHero onOpenConnect={() => setModalOpen(true)} />
      <ChatShowcase />
      <FaqSection />
      <FooterSection />
      <ConnectModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
