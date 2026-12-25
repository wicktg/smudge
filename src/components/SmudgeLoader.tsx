import { SMUDGE_SPLAT_PATH } from "./splat-path";

interface SmudgeLoaderProps {
  visible?: boolean;
  fading?: boolean;
}

export function SmudgeLoader({ visible = true, fading = false }: SmudgeLoaderProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-label="Loading Smudge"
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black transition-opacity duration-300 select-none ${
        fading ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <svg
        viewBox="0 0 256 230"
        aria-hidden="true"
        className="h-auto w-[72px] origin-center text-white animate-[smudgeJelly_1.9s_ease-in-out_infinite] sm:w-[86px]"
      >
        <path fill="currentColor" d={SMUDGE_SPLAT_PATH} />
      </svg>
    </div>
  );
}
