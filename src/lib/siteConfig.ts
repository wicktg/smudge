/**
 * Toggle website visibility:
 * - true  -> normal production website
 * - false -> minimal blank screen with centered "Website goes live soon."
 *
 * You can either change DEFAULT_SITE_LIVE directly or set
 * NEXT_PUBLIC_SITE_LIVE="false" in Vercel Environment Variables and redeploy.
 */
export const DEFAULT_SITE_LIVE = true;

/**
 * Official $SMUDGE Contract Address on Ink Chain (57073).
 */
export const SMUDGE_TOKEN_CA = "0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8";

/**
 * Destination URL when clicking the persistent "$SMUDGE is live" notification.
 */
export const SMUDGE_LIVE_URL =
  "https://www.hookit.fun/token/0x27163c649E305e6178f56a8Aa1ef92cB0fE5C1c8";

export function isSiteLive(): boolean {
  const envVal = process.env.NEXT_PUBLIC_SITE_LIVE?.trim().toLowerCase();
  if (envVal === "false" || envVal === "0") return false;
  if (envVal === "true" || envVal === "1") return true;
  return DEFAULT_SITE_LIVE;
}
