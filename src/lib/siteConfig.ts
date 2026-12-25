/**
 * Toggle website visibility:
 * - true  -> normal production website
 * - false -> minimal blank screen with centered "Website goes live soon."
 *
 * You can either change DEFAULT_SITE_LIVE directly or set
 * NEXT_PUBLIC_SITE_LIVE="false" in Vercel Environment Variables and redeploy.
 */
export const DEFAULT_SITE_LIVE = true;

export function isSiteLive(): boolean {
  const envVal = process.env.NEXT_PUBLIC_SITE_LIVE?.trim().toLowerCase();
  if (envVal === "false" || envVal === "0") return false;
  if (envVal === "true" || envVal === "1") return true;
  return DEFAULT_SITE_LIVE;
}
