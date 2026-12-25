"use client";

import { useState } from "react";

interface FaqItem {
  question: string;
  answer: string;
}

const FAQS: ReadonlyArray<FaqItem> = [
  {
    question: "What is Smudge?",
    answer:
      "Smudge is a Model Context Protocol (MCP) server built for Ink Chain (57073). It lets you check markets, manage positions, and execute trades directly from Claude or ChatGPT using plain English.",
  },
  {
    question: "Does Smudge have access to my main wallet\u2019s private key?",
    answer:
      "No. Your main wallet\u2019s private key is not shared with Claude, ChatGPT, or Smudge. You stay in control of your primary funds through a scoped agent key with strict limits, or by approving transactions directly.",
  },
  {
    question: "How does Scoped Autonomy work?",
    answer:
      "You sign once to create a dedicated session/agent key with rules you define, such as a daily spending cap, allowed protocols (like Nado or xStocks), and an expiry time. Within those limits, your agent can execute trades without repeated wallet popups.",
  },
  {
    question: "What happens if the AI hallucinates or gets a prompt wrong?",
    answer:
      "Any transaction outside your approved contracts, slippage tolerance, or spending cap is automatically blocked on-chain. For extra safety, you can pause or revoke your agent key at any time using agent_update_limits.",
  },
  {
    question: "Which AI clients are supported?",
    answer:
      "Smudge works with any MCP-compatible client using Streamable HTTP, including Claude, ChatGPT, and developer environments like Cursor, via a single copy-paste connector URL.",
  },
  {
    question: "What protocols and tokens can I trade on Ink Chain?",
    answer:
      "Smudge focuses on liquid, established venues on Ink Chain (57073), including Nado and xStocks, along with standard ERC-20 swaps and balance/position tracking across your wallet.",
  },
  {
    question: "Is Smudge free to use, and what is $SMUDGE for?",
    answer:
      "Connecting the MCP and running standard read/execute workflows is free. You only pay normal Ink Chain network gas and protocol swap fees. $SMUDGE is the ecosystem token on Ink Chain, intended for future holder perks like higher API rate limits and priority routing.",
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="relative w-full bg-black px-5 py-16 sm:px-6 sm:py-32"
    >
      <div className="mx-auto grid w-full max-w-[1140px] grid-cols-1 items-start gap-8 sm:gap-12 lg:grid-cols-12 lg:gap-14">
        {/* Left column: heading only */}
        <div className="lg:col-span-5">
          <h2
            id="faq-heading"
            className="font-sans text-[30px] font-medium leading-[1.1] tracking-[-0.03em] text-white sm:text-[44px] sm:leading-[1.08]"
          >
            Frequently
            <br />
            asked questions
          </h2>
        </div>

        {/* Right column: cardless minimalist accordion rows */}
        <div className="divide-y divide-white/[0.08] lg:col-span-7">
          {FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={item.question}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7D9EFA] sm:gap-6 sm:py-5"
                >
                  <span className="font-sans text-[15px] font-medium leading-[1.4] tracking-[-0.01em] text-white sm:text-[16.5px]">
                    {item.question}
                  </span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 font-mono text-[18px] leading-none text-[#7E86A3]"
                  >
                    {isOpen ? "\u2212" : "+"}
                  </span>
                </button>

                {isOpen && (
                  <p className="pb-5 pr-4 font-sans text-[13.5px] leading-[1.6] text-[#8E96B2] sm:pb-6 sm:pr-8 sm:text-[14.5px] sm:leading-[1.65]">
                    {item.answer}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
