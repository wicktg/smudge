import { PixelMotif } from "./PixelMotif";
import {
  CLAUDE_ICON_PATH,
  MCP_HEADLINE_PATH,
  OPENAI_ICON_PATH,
} from "./splat-path";

interface SmudgeHeroProps {
  onOpenConnect: () => void;
}

export function SmudgeHero({ onOpenConnect }: SmudgeHeroProps) {
  return (
    <section className="relative flex min-h-[100svh] w-full items-center justify-center overflow-hidden bg-black px-5 py-10 select-none sm:min-h-screen sm:px-6 sm:py-12">
      {/* Strong horizontal luminous light band across the middle (clean, glitch-free) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: [
            "radial-gradient(120% 44% at 50% 50%, rgba(242, 240, 253, 0.96) 0%, rgba(224, 216, 254, 0.88) 26%, rgba(164, 178, 246, 0.65) 48%, rgba(74, 128, 206, 0.34) 68%, rgba(14, 34, 68, 0.14) 84%, transparent 100%)",
            "linear-gradient(180deg, #000000 0%, #000000 16%, #0D203F 24%, #4B85CA 31%, #9EB2F5 38%, #D9D0FE 44%, #F2F0FD 50%, #DFD5FE 56%, #B4B8FC 64%, #5C95D8 72%, #183E6B 80%, #040710 88%, #000000 100%)",
          ].join(", "),
        }}
      />

      {/* Four pixel-dithered crescent-cluster motifs matching reference positions & compositions */}
      <div
        className="pointer-events-none absolute left-[4%] top-[6%] z-[1] aspect-[74/58] w-[108px] sm:left-[18%] sm:top-[2%] sm:w-[clamp(140px,16vw,250px)]"
        aria-hidden="true"
      >
        <PixelMotif variant="tl" />
      </div>

      <div
        className="pointer-events-none absolute right-[3%] -top-[2%] z-[1] aspect-[74/58] w-[150px] sm:right-[5.5%] sm:-top-[10%] sm:w-[clamp(195px,24vw,370px)]"
        aria-hidden="true"
      >
        <PixelMotif variant="tr" />
      </div>

      <div
        className="pointer-events-none absolute left-[3%] bottom-[2%] z-[1] aspect-[74/58] w-[150px] sm:bottom-[0.5%] sm:w-[clamp(195px,24vw,370px)]"
        aria-hidden="true"
      >
        <PixelMotif variant="bl" />
      </div>

      <div
        className="pointer-events-none absolute right-[4%] bottom-[7%] z-[1] aspect-[74/58] w-[108px] sm:right-[2.8%] sm:bottom-[5%] sm:w-[clamp(140px,16vw,250px)]"
        aria-hidden="true"
      >
        <PixelMotif variant="br" />
      </div>

      {/* Centered minimalist vertical composition */}
      <div className="relative z-10 flex w-full max-w-[1040px] flex-col items-center justify-center">
        {/* Center Vector Wordmark in pure ink black over the luminous light core */}
        <h1 className="sr-only">MCP ON INK</h1>
        <svg
          viewBox="0 0 1862 269"
          role="img"
          aria-label="MCP ON INK"
          className="mt-14 h-auto w-[min(90vw,960px)] text-black sm:mt-[clamp(52px,9.5vh,96px)] sm:w-[min(86vw,960px)]"
        >
          <path fill="currentColor" fillRule="evenodd" d={MCP_HEADLINE_PATH} />
        </svg>

        {/* Bottom CTA Pill in lower dark transition zone */}
        <div className="mt-14 sm:mt-[clamp(52px,9.5vh,96px)]">
          <button
            type="button"
            onClick={onOpenConnect}
            aria-label="Connect Smudge MCP to Claude and ChatGPT"
            className="group inline-flex h-[48px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#383B4A] bg-black px-6 text-white transition-colors duration-200 hover:border-[#5C627A] hover:bg-[#0A0A0C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7D9EFA] sm:h-[54px] sm:px-7"
          >
            <span className="whitespace-nowrap font-mono text-[14.5px] font-normal leading-none tracking-[-0.02em] text-[#F5F6FA] sm:text-[16px]">
              Connect to
            </span>

            <svg
              viewBox="0 0 24 24"
              className="ml-3 mr-2.5 h-[19px] w-[19px] shrink-0 text-white sm:ml-3.5 sm:mr-3 sm:h-[21px] sm:w-[21px]"
              aria-hidden="true"
            >
              <path fill="currentColor" fillRule="evenodd" d={CLAUDE_ICON_PATH} />
            </svg>

            <span className="font-mono text-[14.5px] font-normal leading-none text-white sm:text-[16px]">
              &amp;
            </span>

            <svg
              viewBox="0 0 24 24"
              className="ml-2.5 h-[19px] w-[19px] shrink-0 text-white sm:ml-3 sm:h-[21px] sm:w-[21px]"
              aria-hidden="true"
            >
              <path fill="currentColor" d={OPENAI_ICON_PATH} />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
}
