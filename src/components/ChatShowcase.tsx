"use client";

import { useEffect, useRef, useState } from "react";
import { CLAUDE_ICON_PATH } from "./splat-path";

interface ChatTurn {
  id: string;
  userPrompt: string;
  claudeIntro: string;
  toolLabel: string;
  claudeResult: string;
}

const CHAT_TURNS: ReadonlyArray<ChatTurn> = [
  {
    id: "setup",
    userPrompt: "Connect my dedicated agent wallet with a $500 daily cap",
    claudeIntro: "Connecting your dedicated burner wallet with a hard $500 daily limit.",
    toolLabel: "Used Smudge MCP · agent_connect_wallet",
    claudeResult: "Agent wallet active. Your primary wallet is never touched.",
  },
  {
    id: "markets",
    userPrompt: "Check my USDG balance and live Nado prices",
    claudeIntro: "Checking your Ink wallet balances and live Nado market feeds.",
    toolLabel: "Used Smudge MCP · ink_get_balances & nado_get_markets",
    claudeResult: "You hold 1,420 USDG. ETH-PERP is $1,587.71 and wSPYx is $746.80.",
  },
  {
    id: "swap",
    userPrompt: "Swap 250 USDG into wSPYx",
    claudeIntro: "Routing 250 USDG to wSPYx within your slippage and daily limits.",
    toolLabel: "Used Smudge MCP · execute_swap",
    claudeResult: "Swapped 250 USDG for 0.4208 wSPYx automatically on Ink.",
  },
  {
    id: "settle",
    userPrompt: "Confirm it settled on-chain",
    claudeIntro: "Verifying transaction finality and gas on Ink Chain.",
    toolLabel: "Used Smudge MCP · tx_status",
    claudeResult: "Confirmed in block 14,820,411. Zero popups, $0.002 gas used.",
  },
];

type TurnPhase = 0 | 1 | 2 | 3;

export function ChatShowcase() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [turnIndex, setTurnIndex] = useState(0);
  const [phase, setPhase] = useState<TurnPhase>(0);
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!inView) return;

    let delay = 1000;
    if (phase === 0) delay = 850;
    else if (phase === 1) delay = 750;
    else if (phase === 2) delay = 1150;
    else if (phase === 3) delay = turnIndex === CHAT_TURNS.length - 1 ? 2600 : 1650;

    const timer = window.setTimeout(() => {
      if (phase < 3) {
        setPhase((p) => (p + 1) as TurnPhase);
      } else if (turnIndex < CHAT_TURNS.length - 1) {
        setTurnIndex((i) => i + 1);
        setPhase(0);
      } else {
        setTurnIndex(0);
        setPhase(0);
        setCycle((c) => c + 1);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [inView, turnIndex, phase]);

  // Keep only the previous + current turn inside a strictly contained fixed-height stage
  const startIdx = Math.max(0, turnIndex - 1);
  const visibleTurns = CHAT_TURNS.slice(startIdx, turnIndex + 1);

  return (
    <section
      ref={sectionRef}
      id="chat-demo"
      aria-label="Claude MCP workflow preview"
      className="relative w-full bg-black px-5 py-12 [overflow-anchor:none] sm:px-6 sm:py-32"
    >
      <div className="mx-auto w-full max-w-[780px]">
        {/* Strictly contained fixed-height viewport: zero layout shift or outer padding jump */}
        <div
          className="h-[340px] w-full overflow-hidden [contain:strict] [overflow-anchor:none] sm:h-[460px]"
          style={{
            maskImage:
              "linear-gradient(to bottom, transparent 0%, black 16%, black 95%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent 0%, black 16%, black 95%, transparent 100%)",
          }}
        >
          <div className="flex h-full flex-col justify-end gap-7 pb-4 sm:gap-10">
            {visibleTurns.map((turn, offset) => {
              const absIdx = startIdx + offset;
              const isCurrent = absIdx === turnIndex;
              const activePhase: TurnPhase = isCurrent ? phase : 3;

              return (
                <div
                  key={`${cycle}-${turn.id}`}
                  className={`flex flex-col gap-4 transition-opacity duration-500 sm:gap-6 ${
                    isCurrent ? "opacity-100" : "opacity-45"
                  }`}
                >
                  {/* Right-aligned You pill in Smudge cobalt-periwinkle */}
                  <div className="flex flex-col items-end animate-[fadeSlideUp_0.35s_ease-out_both]">
                    <span className="mb-1.5 pr-1 font-sans text-[11.5px] text-[#787F98] sm:mb-2 sm:text-[12px]">
                      You
                    </span>
                    <div className="max-w-[88%] rounded-[20px] border border-[#3E5AE0]/70 bg-[#1B2C7A] px-4 py-2 font-sans text-[13.5px] leading-snug text-white sm:max-w-[85%] sm:rounded-full sm:px-5 sm:py-2.5 sm:text-[15px]">
                      {turn.userPrompt}
                    </div>
                  </div>

                  {/* Left-aligned Claude reply directly on pure black */}
                  {activePhase >= 1 && (
                    <div className="flex flex-col items-start animate-[fadeSlideUp_0.35s_ease-out_both]">
                      <div className="mb-2 flex items-center gap-2 sm:mb-2.5">
                        <svg
                          viewBox="0 0 24 24"
                          className="h-3.5 w-3.5 text-white"
                          aria-hidden="true"
                        >
                          <path
                            fill="currentColor"
                            fillRule="evenodd"
                            d={CLAUDE_ICON_PATH}
                          />
                        </svg>
                        <span className="font-sans text-[12px] font-medium text-[#8C93AE] sm:text-[12.5px]">
                          Claude
                        </span>
                      </div>

                      <p className="font-sans text-[14px] leading-[1.55] text-[#ECEEF6] sm:text-[15.5px] sm:leading-[1.6]">
                        {turn.claudeIntro}
                      </p>

                      {activePhase >= 2 && (
                        <p className="my-2 font-sans text-[12.5px] leading-snug text-[#7B839F] animate-[fadeSlideUp_0.28s_ease-out_both] sm:my-2.5 sm:text-[13.5px]">
                          <span
                            className={
                              activePhase === 2 ? "animate-pulse text-[#9BB2FF]" : ""
                            }
                          >
                            {activePhase === 2
                              ? turn.toolLabel.replace("Used", "Using")
                              : turn.toolLabel}
                          </span>{" "}
                          <span aria-hidden="true" className="text-[13px] opacity-80">
                            &#8250;
                          </span>
                        </p>
                      )}

                      {activePhase >= 3 && (
                        <p className="font-sans text-[14px] leading-[1.55] text-[#ECEEF6] animate-[fadeSlideUp_0.32s_ease-out_both] sm:text-[15.5px] sm:leading-[1.6]">
                          {turn.claudeResult}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
